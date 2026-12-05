import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Check,
  Copy,
  Eye,
  Italic,
  Link2,
  List,
  ListOrdered,
  Paperclip,
  Redo2,
  Send,
  Sparkles,
  Trash2,
  Underline,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import {
  AiPersonalizationResult,
  EMAIL_LENGTHS,
  EMAIL_PURPOSES,
  EMAIL_TONES,
  EmailAttachmentMeta,
  EmailLength,
  OutreachDraft,
  Prospect,
  UserProfile,
} from '../../shared/types';
import { auraApi } from '../../services/api';
import { getInMemoryGmailToken } from '../../firebase/auth';
import { DirectGmailError, sendEmailDirect, syncDraftDirect } from '../../services/gmailDirect';
import {
  htmlToPlainText,
  plainTextToHtml,
  sanitizeEmailHtmlClient,
} from '../../utils/emailHtml';
import { isValidEmailRecipientList } from '../../utils/mimeBuilder';

export interface ComposerPrefill {
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  body?: string;
  bodyHtml?: string;
  companyName?: string;
  threadId?: string | null;
  inReplyTo?: string | null;
  referencesHeader?: string | null;
  purpose?: string;
}

interface EmailComposerModalProps {
  isOpen: boolean;
  prospect?: Prospect | null;
  initialDraft?: OutreachDraft | null;
  prefill?: ComposerPrefill | null;
  profile: UserProfile;
  gmailConnected: boolean;
  gmailEmail: string | null;
  onConnectGmail: () => Promise<void>;
  onClose: () => void;
  onSavedOrSent: () => Promise<void>;
}

const ALLOWED_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docx',
  'txt',
  'csv',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'xlsx',
  'pptx',
]);
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_ATTACHMENTS = 5;

function getVerifiedEmailForProspect(prospect?: Prospect | null): string {
  if (!prospect) return '';
  if (prospect.contactEmail && prospect.contactEmail.includes('@')) {
    return prospect.contactEmail.trim();
  }
  const verifiedContact = prospect.contacts.find(
    (c) => c.email && c.email.includes('@') && c.emailVerified !== false,
  );
  return verifiedContact?.email?.trim() || '';
}

export const EmailComposerModal: React.FC<EmailComposerModalProps> = ({
  isOpen,
  prospect,
  initialDraft,
  prefill,
  profile,
  gmailConnected,
  gmailEmail,
  onConnectGmail,
  onClose,
  onSavedOrSent,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [draftId, setDraftId] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState('');
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [bodyHtml, setBodyHtml] = useState('');

  const [purpose, setPurpose] = useState<string>('Website Development Proposal');
  const [customPurpose, setCustomPurpose] = useState('');
  const [tone, setTone] = useState<string>('Professional');
  const [length, setLength] = useState<EmailLength>('Medium');
  const [customInstructions, setCustomInstructions] = useState('');

  const [personalization, setPersonalization] = useState<AiPersonalizationResult | null>(null);
  const [personalizationExplanation, setPersonalizationExplanation] = useState('');
  const [attachments, setAttachments] = useState<EmailAttachmentMeta[]>([]);
  const [gmailDraftId, setGmailDraftId] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [inReplyTo, setInReplyTo] = useState<string | null>(null);
  const [referencesHeader, setReferencesHeader] = useState<string | null>(null);

  const [isUserEdited, setIsUserEdited] = useState(false);
  const [historyStack, setHistoryStack] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);

  const [showLinkPrompt, setShowLinkPrompt] = useState(false);
  const [linkUrl, setLinkUrl] = useState('https://');
  const [showPreview, setShowPreview] = useState(false);
  const [showSendConfirm, setShowSendConfirm] = useState(false);
  const [pendingOverwriteAction, setPendingOverwriteAction] = useState<(() => Promise<void>) | null>(null);

  const [busyAi, setBusyAi] = useState(false);
  const [busySave, setBusySave] = useState(false);
  const [busySend, setBusySend] = useState(false);
  const [busyConnectGmail, setBusyConnectGmail] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const verifiedContacts = useMemo(() => {
    if (!prospect) return [];
    const list: Array<{ label: string; email: string }> = [];
    if (prospect.contactEmail && prospect.contactEmail.includes('@')) {
      list.push({ label: 'Primary Company Email', email: prospect.contactEmail.trim() });
    }
    for (const c of prospect.contacts || []) {
      if (c.email && c.email.includes('@') && !list.some((x) => x.email.toLowerCase() === c.email!.toLowerCase())) {
        list.push({ label: `${c.name}${c.title ? ` (${c.title})` : ''}`, email: c.email.trim() });
      }
    }
    return list;
  }, [prospect]);

  const setEditorHtml = (html: string, recordHistory = true) => {
    const clean = sanitizeEmailHtmlClient(html);
    setBodyHtml(clean);
    setBodyText(htmlToPlainText(clean));
    if (editorRef.current && editorRef.current.innerHTML !== clean) {
      editorRef.current.innerHTML = clean;
    }
    if (recordHistory) {
      setHistoryStack((prev) => {
        const sliced = prev.slice(0, historyIdx + 1);
        const next = [...sliced, clean].slice(-30);
        setHistoryIdx(next.length - 1);
        return next;
      });
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    setShowPreview(false);
    setShowSendConfirm(false);
    setPendingOverwriteAction(null);
    setShowLinkPrompt(false);

    if (initialDraft) {
      setDraftId(initialDraft.id);
      setCompanyName(initialDraft.companyName || prospect?.companyName || '');
      setTo(initialDraft.recipientEmail || '');
      setCc(initialDraft.cc || '');
      setBcc(initialDraft.bcc || '');
      setShowCcBcc(Boolean(initialDraft.cc || initialDraft.bcc));
      setSubject(initialDraft.subject || '');
      const initialHtml = initialDraft.bodyHtml
        ? sanitizeEmailHtmlClient(initialDraft.bodyHtml)
        : plainTextToHtml(initialDraft.body || '');
      setBodyHtml(initialHtml);
      setBodyText(initialDraft.body || htmlToPlainText(initialHtml));
      if (editorRef.current) editorRef.current.innerHTML = initialHtml;
      setPurpose(initialDraft.purpose || 'General Business Introduction');
      setTone(initialDraft.tone || 'Professional');
      setLength((initialDraft.length as EmailLength) || 'Medium');
      setPersonalizationExplanation(initialDraft.personalizationExplanation || '');
      setAttachments(initialDraft.attachments || []);
      setGmailDraftId(initialDraft.gmailDraftId || null);
      setThreadId(initialDraft.gmailThreadId || null);
      setInReplyTo(initialDraft.inReplyTo || null);
      setReferencesHeader(initialDraft.referencesHeader || null);
      setIsUserEdited(false);
      setHistoryStack([initialHtml]);
      setHistoryIdx(0);
      setPersonalization(null);
      return;
    }

    if (prefill) {
      setDraftId(null);
      setCompanyName(prefill.companyName || prospect?.companyName || 'Direct Email');
      setTo(prefill.to || getVerifiedEmailForProspect(prospect));
      setCc(prefill.cc || '');
      setBcc(prefill.bcc || '');
      setShowCcBcc(Boolean(prefill.cc || prefill.bcc));
      setSubject(prefill.subject || '');
      const html = prefill.bodyHtml
        ? sanitizeEmailHtmlClient(prefill.bodyHtml)
        : plainTextToHtml(prefill.body || '');
      setBodyHtml(html);
      setBodyText(prefill.body || htmlToPlainText(html));
      if (editorRef.current) editorRef.current.innerHTML = html;
      setPurpose(prefill.purpose || 'Follow-up Email');
      setTone('Professional');
      setLength('Medium');
      setPersonalizationExplanation('');
      setAttachments([]);
      setGmailDraftId(null);
      setThreadId(prefill.threadId || null);
      setInReplyTo(prefill.inReplyTo || null);
      setReferencesHeader(prefill.referencesHeader || null);
      setIsUserEdited(false);
      setHistoryStack([html]);
      setHistoryIdx(0);
      setPersonalization(null);
      return;
    }

    // Fresh compose (possibly opened via Outreach button for a prospect)
    setDraftId(null);
    setCompanyName(prospect?.companyName || 'Direct Outreach');
    setTo(getVerifiedEmailForProspect(prospect));
    setCc('');
    setBcc('');
    setShowCcBcc(false);
    setAttachments([]);
    setGmailDraftId(null);
    setThreadId(null);
    setInReplyTo(null);
    setReferencesHeader(null);
    setIsUserEdited(false);

    if (prospect) {
      const defaultPurpose =
        EMAIL_PURPOSES.find((ep) =>
          ep.toLowerCase().includes((prospect.recommendedService || '').toLowerCase().split(' ')[0] || '___'),
        ) || 'General Business Introduction';
      setPurpose(defaultPurpose);
      setSubject('');
      setBodyHtml('');
      setBodyText('');
      if (editorRef.current) editorRef.current.innerHTML = '';
      setPersonalization(null);
      setPersonalizationExplanation('');
      // Auto-generate personalized draft preview on open for selected company
      void (async () => {
        setBusyAi(true);
        try {
          const res = await auraApi.generateOutreach({
            prospectId: prospect.id,
            purpose: defaultPurpose,
            tone: 'Professional',
            length: 'Medium',
            createDraft: false,
          });
          setSubject(res.personalization.subject);
          const html = sanitizeEmailHtmlClient(
            res.personalization.bodyHtml || plainTextToHtml(res.personalization.body),
          );
          setBodyHtml(html);
          setBodyText(res.personalization.body);
          if (editorRef.current) editorRef.current.innerHTML = html;
          setHistoryStack([html]);
          setHistoryIdx(0);
          setPersonalization(res.personalization);
          setPersonalizationExplanation(res.personalization.personalizationExplanation);
        } catch (err) {
          setFeedback({
            ok: false,
            text: err instanceof Error ? err.message : 'Unable to auto-generate AI draft.',
          });
        } finally {
          setBusyAi(false);
        }
      })();
    } else {
      setSubject('');
      setBodyHtml('');
      setBodyText('');
      if (editorRef.current) editorRef.current.innerHTML = '';
      setPersonalization(null);
      setPersonalizationExplanation('');
      setHistoryStack(['']);
      setHistoryIdx(0);
    }
  }, [isOpen, prospect, initialDraft, prefill]);

  if (!isOpen) return null;

  const effectivePurpose = purpose === 'Custom Purpose' ? (customPurpose.trim() || 'Custom Proposal') : purpose;

  const guardOverwrite = (action: () => Promise<void>) => {
    if (isUserEdited && (subject.trim() || bodyText.trim())) {
      setPendingOverwriteAction(() => action);
    } else {
      void action();
    }
  };

  const runGenerateOrPersonalize = async () => {
    setBusyAi(true);
    setFeedback(null);
    try {
      const res = await auraApi.generateOutreach({
        prospectId: prospect?.id || initialDraft?.prospectId || undefined,
        companyName: companyName || 'Target Company',
        purpose: effectivePurpose,
        tone,
        length,
        customInstructions,
        createDraft: false,
      });
      setSubject(res.personalization.subject);
      const html = sanitizeEmailHtmlClient(
        res.personalization.bodyHtml || plainTextToHtml(res.personalization.body),
      );
      setEditorHtml(html);
      setPersonalization(res.personalization);
      setPersonalizationExplanation(res.personalization.personalizationExplanation);
      setIsUserEdited(false);
      setFeedback({ ok: true, text: 'AI personalized email generated from saved company evidence.' });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'AI generation failed.' });
    } finally {
      setBusyAi(false);
    }
  };

  const runQuickAssist = async (
    action: 'improve' | 'shorten' | 'professional' | 'change_tone' | 'fix_grammar',
  ) => {
    setBusyAi(true);
    setFeedback(null);
    try {
      const res = await auraApi.aiAssistOutreach({
        action,
        subject,
        body: bodyText,
        tone,
        prospectId: prospect?.id || initialDraft?.prospectId || undefined,
      });
      if (res.subject) setSubject(res.subject);
      if (res.body) {
        setEditorHtml(plainTextToHtml(res.body));
        setIsUserEdited(false);
      }
      setFeedback({ ok: true, text: 'Updated email draft using AURA AI editor.' });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'AI edit failed.' });
    } finally {
      setBusyAi(false);
    }
  };

  const handleExecCommand = (command: string, value?: string) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    document.execCommand(command, false, value);
    const nextHtml = sanitizeEmailHtmlClient(editorRef.current.innerHTML);
    setBodyHtml(nextHtml);
    setBodyText(htmlToPlainText(nextHtml));
    setIsUserEdited(true);
    setHistoryStack((prev) => {
      const sliced = prev.slice(0, historyIdx + 1);
      const next = [...sliced, nextHtml].slice(-30);
      setHistoryIdx(next.length - 1);
      return next;
    });
  };

  const handleUndo = () => {
    if (historyIdx <= 0) return;
    const nextIdx = historyIdx - 1;
    const html = historyStack[nextIdx] ?? '';
    setHistoryIdx(nextIdx);
    setBodyHtml(html);
    setBodyText(htmlToPlainText(html));
    if (editorRef.current) editorRef.current.innerHTML = html;
  };

  const handleRedo = () => {
    if (historyIdx >= historyStack.length - 1) return;
    const nextIdx = historyIdx + 1;
    const html = historyStack[nextIdx] ?? '';
    setHistoryIdx(nextIdx);
    setBodyHtml(html);
    setBodyText(htmlToPlainText(html));
    if (editorRef.current) editorRef.current.innerHTML = html;
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(`Subject: ${subject}\n\n${bodyText}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setFeedback(null);
    const next = [...attachments];
    for (const file of Array.from(files)) {
      if (next.length >= MAX_ATTACHMENTS) {
        setFeedback({ ok: false, text: `Maximum ${MAX_ATTACHMENTS} attachments allowed per email.` });
        break;
      }
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        setFeedback({
          ok: false,
          text: `File "${file.name}" blocked. Allowed extensions: ${Array.from(ALLOWED_EXTENSIONS).join(', ')}.`,
        });
        continue;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setFeedback({ ok: false, text: `"${file.name}" exceeds the 5 MB attachment limit.` });
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read attachment file.'));
        reader.readAsDataURL(file);
      });
      const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      next.push({
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        base64Data,
      });
    }
    setAttachments(next);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleConnectGmailClick = async () => {
    setBusyConnectGmail(true);
    setFeedback(null);
    try {
      await onConnectGmail();
      setFeedback({ ok: true, text: 'Gmail connected. Ready to sync drafts and send.' });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to connect Gmail.',
      });
    } finally {
      setBusyConnectGmail(false);
    }
  };

  const persistDraft = async (syncToGmail = false): Promise<OutreachDraft> => {
    const cleanSubject = subject.trim() || '(No Subject)';
    const cleanBody = bodyText.trim() || htmlToPlainText(bodyHtml) || ' ';
    const cleanBodyHtml = sanitizeEmailHtmlClient(bodyHtml || plainTextToHtml(cleanBody));
    const payload = {
      prospectId: prospect?.id ?? initialDraft?.prospectId ?? null,
      companyName: companyName.trim() || 'Direct Outreach',
      recipientEmail: to.trim(),
      cc: cc.trim(),
      bcc: bcc.trim(),
      subject: cleanSubject,
      body: cleanBody,
      bodyHtml: cleanBodyHtml,
      purpose: effectivePurpose,
      tone,
      length,
      recommendedService:
        personalization?.recommendedService ||
        prospect?.recommendedService ||
        profile.services[0] ||
        '',
      personalizationExplanation,
      sources: prospect?.sourceUrls || initialDraft?.sources || [],
      attachments,
      gmailDraftId,
      gmailThreadId: threadId,
      inReplyTo,
      referencesHeader,
    };

    let saved: OutreachDraft;
    if (draftId) {
      const res = await auraApi.updateOutreach(draftId, payload);
      saved = res.draft;
    } else {
      const res = await auraApi.createOutreach(payload);
      saved = res.draft;
      setDraftId(saved.id);
    }

    if (syncToGmail && gmailConnected) {
      const gmailToken = getInMemoryGmailToken();
      if (!gmailToken) {
        throw new DirectGmailError(
          'Your Gmail authorization expired or is missing in this session. Click Reconnect Gmail to sync drafts.',
          'AUTH',
        );
      }

      try {
        const synced = await syncDraftDirect({
          accessToken: gmailToken,
          gmailDraftId,
          to: to.trim(),
          cc: cc.trim(),
          bcc: bcc.trim(),
          from: gmailEmail || undefined,
          subject: cleanSubject,
          body: cleanBody,
          bodyHtml: cleanBodyHtml,
          threadId,
          inReplyTo,
          references: referencesHeader,
          attachments,
        });
        setGmailDraftId(synced.id);
        const upd = await auraApi.updateOutreach(saved.id, { gmailDraftId: synced.id });
        saved = upd.draft;
      } catch (err) {
        if (err instanceof DirectGmailError && err.code === 'NETWORK') {
          const synced = await auraApi.syncDraftToGmail(saved.id);
          saved = synced.draft;
          setGmailDraftId(synced.gmailDraftId);
        } else {
          throw err;
        }
      }
    }
    return saved;
  };

  const handleSaveDraft = async (syncToGmail = false) => {
    setBusySave(true);
    setFeedback(null);
    try {
      await persistDraft(syncToGmail);
      setIsUserEdited(false);
      setFeedback({
        ok: true,
        text: syncToGmail
          ? 'Draft saved to AURA and synced to Gmail Drafts.'
          : 'Draft saved securely to AURA.',
      });
      void onSavedOrSent().catch(() => undefined);
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Unable to save draft.' });
    } finally {
      setBusySave(false);
    }
  };

  const handleConfirmSend = async () => {
    if (!gmailConnected) {
      setFeedback({ ok: false, text: 'Connect your Gmail account before sending emails.' });
      setShowSendConfirm(false);
      return;
    }
    if (!isValidEmailRecipientList(to)) {
      setFeedback({ ok: false, text: 'Enter a valid recipient email address in the To field.' });
      setShowSendConfirm(false);
      return;
    }
    if (cc.trim() && !isValidEmailRecipientList(cc)) {
      setFeedback({ ok: false, text: 'Enter valid email address(es) in the CC field.' });
      setShowSendConfirm(false);
      return;
    }
    if (bcc.trim() && !isValidEmailRecipientList(bcc)) {
      setFeedback({ ok: false, text: 'Enter valid email address(es) in the BCC field.' });
      setShowSendConfirm(false);
      return;
    }

    const gmailToken = getInMemoryGmailToken();
    if (!gmailToken) {
      setFeedback({
        ok: false,
        text: 'Your Gmail authorization expired or is missing in this session. Click Reconnect Gmail to authorize sending.',
      });
      setShowSendConfirm(false);
      return;
    }

    setBusySend(true);
    setFeedback(null);
    let savedDraft: OutreachDraft | null = null;
    try {
      savedDraft = await persistDraft(false);

      let sentResult: { messageId: string; threadId?: string } | null = null;
      let dispatchedViaServer = false;

      try {
        sentResult = await sendEmailDirect({
          accessToken: gmailToken,
          to: to.trim(),
          cc: cc.trim(),
          bcc: bcc.trim(),
          from: gmailEmail || undefined,
          subject: savedDraft.subject,
          body: savedDraft.body,
          bodyHtml: savedDraft.bodyHtml,
          threadId: savedDraft.gmailThreadId,
          inReplyTo: savedDraft.inReplyTo,
          references: savedDraft.referencesHeader,
          attachments: savedDraft.attachments,
        });
      } catch (directErr) {
        if (directErr instanceof DirectGmailError && directErr.code === 'NETWORK') {
          await auraApi.sendOutreach(savedDraft.id, gmailEmail || undefined);
          dispatchedViaServer = true;
        } else {
          throw directErr;
        }
      }

      if (!dispatchedViaServer && sentResult) {
        try {
          await auraApi.recordSentOutreach(savedDraft.id, {
            messageId: sentResult.messageId,
            threadId: sentResult.threadId || savedDraft.gmailThreadId || null,
            sentFromEmail: gmailEmail || undefined,
            gmailDraftId: savedDraft.gmailDraftId,
          });
        } catch {
          setShowSendConfirm(false);
          setFeedback({
            ok: true,
            text: 'Email sent via Gmail! Workspace log sync will complete on next refresh.',
          });
          void onSavedOrSent().catch(() => undefined);
          return;
        }
      }

      setShowSendConfirm(false);
      void onSavedOrSent().catch(() => undefined);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Send failed.';
      if (savedDraft) {
        void auraApi
          .updateOutreach(savedDraft.id, { status: 'FAILED', errorMessage: msg })
          .catch(() => undefined);
      }
      setFeedback({ ok: false, text: msg });
      setShowSendConfirm(false);
      void onSavedOrSent().catch(() => undefined);
    } finally {
      setBusySend(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Outreach Email Composer"
    >
      <div className="w-full max-w-5xl h-[100dvh] sm:h-auto sm:max-h-[94dvh] rounded-none sm:rounded-xl border border-neutral-200 bg-white flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-neutral-200 flex items-center justify-between gap-3 bg-white shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-sm bg-orange-600 shrink-0" aria-hidden="true" />
              <h3 className="text-sm sm:text-base font-semibold text-black truncate">
                Email Composer — {companyName || 'New Outreach'}
              </h3>
            </div>
            <p className="text-xs text-neutral-600 truncate mt-0.5">
              {prospect
                ? `${prospect.industry || 'Company'} · ${prospect.website || 'No website recorded'}`
                : 'Compose, personalize with Gemini, save draft, or send via Gmail'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close composer"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-neutral-200 text-neutral-600 hover:text-black hover:bg-orange-50 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Main Scrollable Grid */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          {/* Left: Email Editor (8 cols) */}
          <div className="lg:col-span-8 p-3.5 sm:p-5 space-y-3 border-b lg:border-b-0 lg:border-r border-neutral-200 min-w-0">
            {/* From */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-200 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-medium text-neutral-600 w-11 sm:w-12 shrink-0">From</span>
                {gmailConnected && gmailEmail ? (
                  <span className="font-medium text-black truncate">{gmailEmail} (Gmail Connected)</span>
                ) : (
                  <span className="text-orange-700 font-medium break-words">
                    Gmail not connected — authorize your Gmail account to send
                  </span>
                )}
              </div>
              {!gmailConnected && (
                <button
                  type="button"
                  disabled={busyConnectGmail}
                  onClick={() => void handleConnectGmailClick()}
                  className="px-3 py-1.5 min-h-[36px] rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
                >
                  {busyConnectGmail ? 'Connecting...' : 'Connect Gmail'}
                </button>
              )}
            </div>

            {/* To / CC / BCC */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <label htmlFor="comp-to" className="text-xs font-medium text-neutral-600 w-11 sm:w-12 shrink-0">
                  To
                </label>
                <input
                  id="comp-to"
                  type="text"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  placeholder={
                    prospect && !to
                      ? 'Enter recipient email manually'
                      : 'recipient@company.com'
                  }
                  className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                <button
                  type="button"
                  onClick={() => setShowCcBcc((v) => !v)}
                  className="px-2.5 h-10 rounded-lg border border-neutral-300 bg-white text-xs text-black hover:border-orange-600 shrink-0 cursor-pointer"
                >
                  {showCcBcc ? 'Hide CC' : 'CC / BCC'}
                </button>
              </div>

              {verifiedContacts.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 sm:pl-14 text-xs">
                  <span className="text-neutral-500">Verified contacts:</span>
                  {verifiedContacts.map((vc) => (
                    <button
                      key={vc.email}
                      type="button"
                      onClick={() => setTo(vc.email)}
                      className={`px-2 py-1 min-h-[32px] rounded border text-xs break-all text-left cursor-pointer ${
                        to.toLowerCase() === vc.email.toLowerCase()
                          ? 'border-orange-600 bg-orange-50 text-orange-700 font-medium'
                          : 'border-neutral-300 bg-white text-black hover:border-orange-400'
                      }`}
                    >
                      {vc.label}: {vc.email}
                    </button>
                  ))}
                </div>
              )}

              {showCcBcc && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="flex items-center gap-2">
                    <label htmlFor="comp-cc" className="text-xs font-medium text-neutral-600 w-11 sm:w-12 shrink-0">
                      CC
                    </label>
                    <input
                      id="comp-cc"
                      type="text"
                      value={cc}
                      onChange={(e) => setCc(e.target.value)}
                      placeholder="cc@example.com"
                      className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-xs focus:outline-none focus:ring-2 focus:ring-orange-600"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="comp-bcc" className="text-xs font-medium text-neutral-600 w-11 sm:w-12 shrink-0">
                      BCC
                    </label>
                    <input
                      id="comp-bcc"
                      type="text"
                      value={bcc}
                      onChange={(e) => setBcc(e.target.value)}
                      placeholder="bcc@example.com"
                      className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-xs focus:outline-none focus:ring-2 focus:ring-orange-600"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2">
                <label htmlFor="comp-subject" className="text-xs font-medium text-neutral-600 w-11 sm:w-12 shrink-0">
                  Subject
                </label>
                <input
                  id="comp-subject"
                  type="text"
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    setIsUserEdited(true);
                  }}
                  placeholder="Enter a clear, compelling subject line..."
                  className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm font-medium focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
            </div>

            {/* Rich Text Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 sm:px-2.5 py-1.5 rounded-lg border border-neutral-200 bg-neutral-50">
              <div className="flex flex-wrap items-center gap-0.5 sm:gap-1">
                <button type="button" onClick={() => handleExecCommand('bold')} title="Bold" aria-label="Bold" className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded hover:bg-orange-100 text-black cursor-pointer">
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => handleExecCommand('italic')} title="Italic" aria-label="Italic" className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded hover:bg-orange-100 text-black cursor-pointer">
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => handleExecCommand('underline')} title="Underline" aria-label="Underline" className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded hover:bg-orange-100 text-black cursor-pointer">
                  <Underline className="w-3.5 h-3.5" />
                </button>
                <span className="w-px h-4 bg-neutral-300 mx-1" />
                <button type="button" onClick={() => handleExecCommand('insertUnorderedList')} title="Bullet List" aria-label="Bullet list" className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded hover:bg-orange-100 text-black cursor-pointer">
                  <List className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => handleExecCommand('insertOrderedList')} title="Numbered List" aria-label="Numbered list" className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded hover:bg-orange-100 text-black cursor-pointer">
                  <ListOrdered className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowLinkPrompt((v) => !v)}
                  title="Insert Link"
                  aria-label="Insert Link"
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded hover:bg-orange-100 text-black cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                </button>
                <span className="w-px h-4 bg-neutral-300 mx-1" />
                <button type="button" onClick={handleUndo} disabled={historyIdx <= 0} title="Undo" aria-label="Undo" className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded hover:bg-orange-100 text-black disabled:opacity-35 cursor-pointer">
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={handleRedo} disabled={historyIdx >= historyStack.length - 1} title="Redo" aria-label="Redo" className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded hover:bg-orange-100 text-black disabled:opacity-35 cursor-pointer">
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-2.5 py-1.5 min-h-[36px] rounded border border-neutral-300 bg-white text-xs text-black hover:border-orange-600 inline-flex items-center gap-1 cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3 text-orange-600" /> : <Copy className="w-3 h-3 text-orange-600" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <label className="px-2.5 py-1.5 min-h-[36px] rounded border border-neutral-300 bg-white text-xs text-black hover:border-orange-600 inline-flex items-center gap-1 cursor-pointer">
                  <Paperclip className="w-3 h-3 text-orange-600" />
                  <span>Attach</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    onChange={(e) => handleFilesSelected(e.target.files)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {showLinkPrompt && (
              <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg border border-orange-300 bg-orange-50 text-xs">
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://your-site.com"
                  className="flex-1 min-w-[180px] h-9 px-2.5 rounded border border-neutral-300 bg-white text-black text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (/^https?:\/\//i.test(linkUrl.trim())) {
                      handleExecCommand('createLink', linkUrl.trim());
                    }
                    setShowLinkPrompt(false);
                  }}
                  className="px-3 h-9 rounded bg-orange-600 text-white font-medium cursor-pointer"
                >
                  Insert Link
                </button>
                <button
                  type="button"
                  onClick={() => setShowLinkPrompt(false)}
                  className="px-2.5 h-9 rounded border border-neutral-300 bg-white text-black cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            {/* Quick AI Editing Pills */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-neutral-500 mr-1">AI Quick Edit:</span>
              {(
                [
                  ['improve', 'Improve Writing'],
                  ['shorten', 'Shorten'],
                  ['professional', 'Make Professional'],
                  ['change_tone', `Apply ${tone} Tone`],
                  ['fix_grammar', 'Fix Grammar'],
                ] as const
              ).map(([action, label]) => (
                <button
                  key={action}
                  type="button"
                  disabled={busyAi || !bodyText.trim()}
                  onClick={() => guardOverwrite(() => runQuickAssist(action))}
                  className="px-2.5 py-1.5 min-h-[34px] rounded border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 disabled:opacity-40 cursor-pointer"
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Editable Rich Text Surface */}
            <div className="relative">
              {busyAi && (
                <div className="absolute inset-0 bg-white/80 z-10 flex items-center justify-center rounded-lg">
                  <span className="text-xs font-medium text-orange-600">
                    AURA Gemini is crafting your email...
                  </span>
                </div>
              )}
              <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                aria-label="Email body editor"
                onInput={(e) => {
                  const html = sanitizeEmailHtmlClient((e.target as HTMLDivElement).innerHTML);
                  setBodyHtml(html);
                  setBodyText(htmlToPlainText(html));
                  setIsUserEdited(true);
                }}
                className="min-h-[220px] sm:min-h-[260px] max-h-[360px] overflow-y-auto p-3.5 sm:p-4 rounded-lg border border-neutral-300 bg-white text-sm text-black leading-relaxed break-words focus:outline-none focus:ring-2 focus:ring-orange-600 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-orange-600 [&_a]:underline [&_p]:mb-2"
              />
            </div>

            {/* Attachments List */}
            {attachments.length > 0 && (
              <div className="p-3 rounded-lg border border-neutral-200 bg-neutral-50 space-y-1.5">
                <p className="text-xs font-medium text-black">
                  Attachments ({attachments.length}/{MAX_ATTACHMENTS})
                </p>
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-2 px-2.5 py-1 rounded border border-neutral-300 bg-white text-xs text-black"
                    >
                      <Paperclip className="w-3 h-3 text-orange-600" />
                      <span className="truncate max-w-[180px]">{att.filename}</span>
                      <span className="text-neutral-500 font-mono">
                        {Math.max(1, Math.round(att.sizeBytes / 1024))}KB
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                        aria-label={`Remove ${att.filename}`}
                        className="text-neutral-500 hover:text-orange-700 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {feedback && (
              <div
                className={`p-3 rounded-lg border text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
                  feedback.ok
                    ? 'border-orange-300 bg-orange-50 text-black'
                    : 'border-orange-500 bg-orange-50 text-orange-800'
                }`}
              >
                <span className="flex-1 min-w-[200px] break-words">{feedback.text}</span>
                {!feedback.ok && /gmail|reconnect|authoriz|scope|expired|session/i.test(feedback.text) && (
                  <button
                    type="button"
                    disabled={busyConnectGmail}
                    onClick={() => void handleConnectGmailClick()}
                    className="px-3 py-1.5 min-h-[36px] rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-medium shrink-0 cursor-pointer"
                  >
                    {busyConnectGmail ? 'Connecting...' : 'Reconnect Gmail'}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Right: AI Personalization & Options (4 cols) */}
          <div className="lg:col-span-4 p-3.5 sm:p-5 bg-neutral-50 space-y-4 min-w-0">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-black flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-orange-600" />
                <span>AI Email Generator</span>
              </h4>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="ai-purpose" className="block text-xs font-medium text-neutral-700 mb-1">
                  Email Purpose
                </label>
                <select
                  id="ai-purpose"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 bg-white text-black text-xs focus:outline-none focus:ring-2 focus:ring-orange-600"
                >
                  {EMAIL_PURPOSES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              {purpose === 'Custom Purpose' && (
                <div>
                  <label htmlFor="ai-custom-purpose" className="block text-xs font-medium text-neutral-700 mb-1">
                    Custom Purpose
                  </label>
                  <input
                    id="ai-custom-purpose"
                    type="text"
                    value={customPurpose}
                    onChange={(e) => setCustomPurpose(e.target.value)}
                    placeholder="e.g., Security Audit Proposal"
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 bg-white text-black text-xs"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="ai-tone" className="block text-xs font-medium text-neutral-700 mb-1">
                    Tone
                  </label>
                  <select
                    id="ai-tone"
                    value={tone}
                    onChange={(e) => setTone(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 bg-white text-black text-xs focus:outline-none focus:ring-2 focus:ring-orange-600"
                  >
                    {EMAIL_TONES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ai-length" className="block text-xs font-medium text-neutral-700 mb-1">
                    Length
                  </label>
                  <select
                    id="ai-length"
                    value={length}
                    onChange={(e) => setLength(e.target.value as EmailLength)}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 bg-white text-black text-xs focus:outline-none focus:ring-2 focus:ring-orange-600"
                  >
                    {EMAIL_LENGTHS.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="ai-custom-notes" className="block text-xs font-medium text-neutral-700 mb-1">
                  Additional Focus (optional)
                </label>
                <textarea
                  id="ai-custom-notes"
                  rows={2}
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                  placeholder="Highlight fast onboarding, integration ROI, or case study..."
                  className="w-full px-2.5 py-2 rounded-lg border border-neutral-300 bg-white text-black text-xs focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>

              <button
                type="button"
                disabled={busyAi}
                onClick={() => guardOverwrite(runGenerateOrPersonalize)}
                className="w-full py-2.5 px-3 min-h-[40px] rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{subject || bodyText ? 'AI Personalize & Regenerate' : 'AI Personalize Email'}</span>
              </button>
            </div>

            {/* Why AURA Generated This Email */}
            <div className="p-4 rounded-xl border border-neutral-200 bg-white space-y-3">
              <p className="text-xs font-semibold text-black">
                Why AURA generated this email
              </p>
              <p className="text-xs text-neutral-700 leading-relaxed break-words">
                {personalizationExplanation ||
                  (prospect
                    ? `Using ${prospect.companyName}'s Crustdata/Olostep profile and your offered services.`
                    : 'Click AI Personalize Email to tailor copy to your services and target company.')}
              </p>

              {personalization && (
                <div className="space-y-2.5 pt-2 border-t border-neutral-200 text-xs">
                  <div>
                    <p className="font-semibold text-orange-600 mb-1">Verified Facts Used</p>
                    {personalization.verifiedFactsUsed.length > 0 ? (
                      <ul className="list-disc pl-4 space-y-0.5 text-neutral-800">
                        {personalization.verifiedFactsUsed.map((f, i) => (
                          <li key={i} className="break-words">{f}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-neutral-500">None recorded on prospect yet.</p>
                    )}
                  </div>

                  <div>
                    <p className="font-semibold text-black mb-1">Observed Opportunity Signals</p>
                    {personalization.observedSignalsUsed.length > 0 ? (
                      <ul className="list-disc pl-4 space-y-0.5 text-neutral-800">
                        {personalization.observedSignalsUsed.map((s, i) => (
                          <li key={i} className="break-words">{s}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-neutral-500">None recorded yet.</p>
                    )}
                  </div>

                  <div>
                    <p className="font-semibold text-orange-700 mb-1">AI-Generated Hypotheses</p>
                    {personalization.aiHypotheses.length > 0 ? (
                      <ul className="list-disc pl-4 space-y-0.5 text-neutral-700">
                        {personalization.aiHypotheses.map((h, i) => (
                          <li key={i} className="break-words">{h}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-neutral-500">No speculative hypotheses added.</p>
                    )}
                  </div>

                  <div className="pt-1 border-t border-neutral-200">
                    <p className="text-neutral-600">
                      Recommended Service:{' '}
                      <span className="font-medium text-black">{personalization.recommendedService}</span>
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-3.5 sm:px-5 py-3 pb-safe border-t border-neutral-200 bg-white flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:bg-neutral-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setShowPreview(true)}
              className="px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:border-orange-600 hover:bg-orange-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-orange-600" />
              <span>Preview</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(!to.trim() || !subject.trim()) && (
              <span className="text-[11px] text-neutral-500 w-full sm:w-auto sm:mr-1">
                {!to.trim() && !subject.trim()
                  ? 'Add recipient email & subject to send'
                  : !to.trim()
                    ? 'Add recipient email (To) to send'
                    : 'Add email subject to send'}
              </span>
            )}
            <button
              type="button"
              disabled={busySave || busySend}
              onClick={() => handleSaveDraft(false)}
              className="px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:border-orange-600 hover:bg-orange-50 disabled:opacity-50 cursor-pointer"
            >
              {busySave ? 'Saving...' : 'Save Draft'}
            </button>
            {gmailConnected && (
              <button
                type="button"
                disabled={busySave || busySend}
                onClick={() => handleSaveDraft(true)}
                className="px-3.5 py-2 min-h-[40px] rounded-lg border border-orange-300 bg-orange-50 text-orange-700 text-xs font-medium hover:bg-orange-100 disabled:opacity-50 cursor-pointer"
              >
                Sync to Gmail Drafts
              </button>
            )}
            <button
              type="button"
              disabled={busySend || !to.trim() || !subject.trim()}
              title={
                !to.trim()
                  ? 'Enter a recipient email in the To field before sending'
                  : !subject.trim()
                    ? 'Enter a subject line before sending'
                    : 'Review and send email via Gmail'
              }
              onClick={() => {
                if (!isValidEmailRecipientList(to)) {
                  setFeedback({
                    ok: false,
                    text: 'Enter a valid recipient email address in the To field.',
                  });
                  return;
                }
                if (cc.trim() && !isValidEmailRecipientList(cc)) {
                  setFeedback({
                    ok: false,
                    text: 'Enter valid email address(es) in the CC field.',
                  });
                  return;
                }
                if (bcc.trim() && !isValidEmailRecipientList(bcc)) {
                  setFeedback({
                    ok: false,
                    text: 'Enter valid email address(es) in the BCC field.',
                  });
                  return;
                }
                setFeedback(null);
                setShowSendConfirm(true);
              }}
              className="px-4 py-2 min-h-[40px] rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{busySend ? 'Sending...' : 'Send Email'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Overwrite Confirmation Dialog */}
      {pendingOverwriteAction && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-3 sm:p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-xl border border-neutral-200 bg-white p-5 sm:p-6 space-y-4">
            <h4 className="text-base font-semibold text-black">Replace your edited draft?</h4>
            <p className="text-xs text-neutral-600 leading-relaxed">
              You have manual edits in this email. Regenerating will replace the current Subject and Body.
            </p>
            <div className="flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPendingOverwriteAction(null)}
                className="px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium cursor-pointer"
              >
                Keep My Edits
              </button>
              <button
                type="button"
                onClick={() => {
                  const fn = pendingOverwriteAction;
                  setPendingOverwriteAction(null);
                  void fn();
                }}
                className="px-3.5 py-2 min-h-[40px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
              >
                Regenerate Email
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Email Preview Modal */}
      {showPreview && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-3 sm:p-4" role="dialog" aria-modal="true" aria-label="Email Preview">
          <div className="w-full max-w-2xl max-h-[90dvh] rounded-xl border border-neutral-200 bg-white overflow-hidden flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between shrink-0">
              <h4 className="text-sm font-semibold text-black">Email Preview</h4>
              <button type="button" onClick={() => setShowPreview(false)} aria-label="Close preview" className="min-h-[36px] min-w-[36px] flex items-center justify-center text-neutral-600 hover:text-black cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 sm:p-5 space-y-3 text-xs overflow-y-auto flex-1">
              <div className="space-y-1 pb-3 border-b border-neutral-200 break-words">
                <p><span className="text-neutral-500 font-medium">From:</span> <span className="text-black break-all">{gmailEmail || 'Gmail not connected'}</span></p>
                <p><span className="text-neutral-500 font-medium">To:</span> <span className="text-black break-all">{to || '(empty)'}</span></p>
                {cc && <p><span className="text-neutral-500 font-medium">CC:</span> <span className="text-black break-all">{cc}</span></p>}
                {bcc && <p><span className="text-neutral-500 font-medium">BCC:</span> <span className="text-black break-all">{bcc}</span></p>}
                <p><span className="text-neutral-500 font-medium">Subject:</span> <span className="text-black font-semibold">{subject || '(No Subject)'}</span></p>
              </div>
              <div
                className="text-sm text-black leading-relaxed break-words [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-orange-600 [&_a]:underline [&_p]:mb-2"
                dangerouslySetInnerHTML={{
                  __html: sanitizeEmailHtmlClient(bodyHtml || plainTextToHtml(bodyText)),
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Explicit Send Confirmation Modal */}
      {showSendConfirm && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-3 sm:p-4" role="dialog" aria-modal="true" aria-label="Confirm Send Email">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-xl border border-neutral-200 bg-white p-5 sm:p-6 space-y-4">
            <h4 className="text-base font-semibold text-black">Confirm Email Dispatch</h4>
            <p className="text-xs text-neutral-600">
              Review these details before sending this message through your connected Gmail account:
            </p>
            <div className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50 space-y-1.5 text-xs break-words">
              <p><span className="text-neutral-500">Sending Account:</span> <span className="font-medium text-black break-all">{gmailEmail || 'Not connected'}</span></p>
              <p><span className="text-neutral-500">Recipient:</span> <span className="font-medium text-black break-all">{to}</span></p>
              {cc && <p><span className="text-neutral-500">CC:</span> <span className="text-black break-all">{cc}</span></p>}
              <p><span className="text-neutral-500">Subject:</span> <span className="font-medium text-black">{subject}</span></p>
              {attachments.length > 0 && (
                <p><span className="text-neutral-500">Attachments:</span> <span className="text-black">{attachments.map((a) => a.filename).join(', ')}</span></p>
              )}
            </div>
            {!gmailConnected && (
              <p className="text-xs font-medium text-orange-700">
                Gmail is currently disconnected. Connect Gmail first to send this email.
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowSendConfirm(false)}
                className="px-4 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              {!gmailConnected ? (
                <button
                  type="button"
                  disabled={busyConnectGmail}
                  onClick={() => void handleConnectGmailClick()}
                  className="px-4 py-2 min-h-[40px] rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
                >
                  {busyConnectGmail ? 'Connecting...' : 'Connect Gmail'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busySend}
                  onClick={handleConfirmSend}
                  className="px-4 py-2 min-h-[40px] rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
                >
                  {busySend ? 'Sending...' : 'Confirm & Send Email'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

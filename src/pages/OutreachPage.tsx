import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Download,
  Forward,
  Inbox,
  LayoutGrid,
  Mail,
  MailPlus,
  Paperclip,
  RefreshCw,
  Reply,
  Search,
  Send,
  Star,
  Trash2,
  Unplug,
} from 'lucide-react';
import {
  FollowUpItem,
  GmailMessageDetail,
  GmailMessageSummary,
  GmailThreadDetail,
  OUTREACH_STATUS_LABELS,
  OutreachDraft,
  OutreachStatus,
  Prospect,
  UserProfile,
} from '../shared/types';
import { auraApi } from '../services/api';
import { sanitizeEmailHtmlClient } from '../utils/emailHtml';
import { ComposerPrefill } from '../components/outreach/EmailComposerModal';
import { OutreachAiAssistant } from '../components/outreach/OutreachAiAssistant';

export type OutreachTab =
  | 'overview'
  | 'inbox'
  | 'sent'
  | 'drafts'
  | 'starred'
  | 'follow_ups'
  | 'failed';

interface OutreachPageProps {
  profile: UserProfile;
  prospects: Prospect[];
  drafts: OutreachDraft[];
  followUps: FollowUpItem[];
  gmailConnected: boolean;
  gmailEmail: string | null;
  onConnectGmail: () => Promise<void>;
  onDisconnectGmail: () => void;
  onRefresh: () => Promise<void>;
  onOpenComposer: (opts: {
    prospect?: Prospect | null;
    draft?: OutreachDraft | null;
    prefill?: ComposerPrefill | null;
  }) => void;
  onSelectProspect: (prospect: Prospect) => void;
}

export const OutreachPage: React.FC<OutreachPageProps> = ({
  prospects,
  drafts,
  followUps,
  gmailConnected,
  gmailEmail,
  onConnectGmail,
  onDisconnectGmail,
  onRefresh,
  onOpenComposer,
  onSelectProspect,
}) => {
  const [tab, setTab] = useState<OutreachTab>('overview');
  const [showAssistant, setShowAssistant] = useState(true);

  const [gmailMessages, setGmailMessages] = useState<GmailMessageSummary[]>([]);
  const [gmailLoading, setGmailLoading] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);

  const [selectedThread, setSelectedThread] = useState<GmailThreadDetail | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<GmailMessageDetail | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);

  const [syncingReplies, setSyncingReplies] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [deleteConfirmDraft, setDeleteConfirmDraft] = useState<OutreachDraft | null>(null);
  const [creatingFollowUpFor, setCreatingFollowUpFor] = useState<string | null>(null);

  const draftItems = useMemo(
    () => drafts.filter((d) => d.status === 'DRAFT' || d.status === 'APPROVED'),
    [drafts],
  );
  const sentDrafts = useMemo(() => drafts.filter((d) => d.status === 'SENT'), [drafts]);
  const failedDrafts = useMemo(() => drafts.filter((d) => d.status === 'FAILED'), [drafts]);
  const pendingFollowUps = useMemo(
    () => followUps.filter((f) => f.status === 'PENDING' || f.status === 'APPROVED'),
    [followUps],
  );
  const uncontactedProspects = useMemo(
    () =>
      prospects
        .filter((p) => p.outreachStatus === OutreachStatus.NOT_CONTACTED)
        .sort((a, b) => b.score - a.score),
    [prospects],
  );

  const loadMailbox = useCallback(
    async (box: 'inbox' | 'sent' | 'starred') => {
      if (!gmailConnected) {
        setGmailMessages([]);
        return;
      }
      setGmailLoading(true);
      setGmailError(null);
      try {
        const res = await auraApi.listGmailMessages({
          box,
          q: searchQuery.trim() || undefined,
          maxResults: 25,
        });
        setGmailMessages(res.messages);
      } catch (err) {
        setGmailError(err instanceof Error ? err.message : 'Unable to fetch Gmail messages.');
      } finally {
        setGmailLoading(false);
      }
    },
    [gmailConnected, searchQuery],
  );

  useEffect(() => {
    if (tab === 'inbox' || tab === 'sent' || tab === 'starred') {
      void loadMailbox(tab);
    }
  }, [tab, gmailConnected, loadMailbox]);

  const handleOpenMessage = async (msg: GmailMessageSummary) => {
    setThreadLoading(true);
    setGmailError(null);
    try {
      const [detailRes, threadRes] = await Promise.all([
        auraApi.getGmailMessage(msg.id),
        auraApi.getGmailThread(msg.threadId),
      ]);
      setSelectedMessage(detailRes.message);
      setSelectedThread(threadRes.thread);
      if (msg.isUnread) {
        await auraApi.markGmailRead(msg.id, true).catch(() => undefined);
        setGmailMessages((prev) =>
          prev.map((m) => (m.id === msg.id ? { ...m, isUnread: false } : m)),
        );
      }
    } catch (err) {
      setGmailError(err instanceof Error ? err.message : 'Failed to load email thread.');
    } finally {
      setThreadLoading(false);
    }
  };

  const handleToggleStar = async (msg: GmailMessageSummary, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextStar = !msg.isStarred;
    try {
      await auraApi.setGmailStarred(msg.id, nextStar);
      setGmailMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, isStarred: nextStar } : m)),
      );
      if (selectedMessage?.id === msg.id) {
        setSelectedMessage({ ...selectedMessage, isStarred: nextStar });
      }
    } catch (err) {
      setGmailError(err instanceof Error ? err.message : 'Failed to update star status.');
    }
  };

  const handleSyncReplies = async () => {
    if (!gmailConnected) return;
    setSyncingReplies(true);
    setStatusBanner(null);
    try {
      const res = await auraApi.syncGmailReplies();
      setStatusBanner(
        res.matchedReplies > 0
          ? `Synced Gmail replies: ${res.matchedReplies} new prospect reply(s) logged.`
          : 'Synced Gmail Inbox — no new prospect replies detected yet.',
      );
      await onRefresh();
    } catch (err) {
      setGmailError(err instanceof Error ? err.message : 'Failed to sync replies.');
    } finally {
      setSyncingReplies(false);
    }
  };

  const handleCreateAiFollowUp = async (d: OutreachDraft) => {
    setCreatingFollowUpFor(d.id);
    try {
      await auraApi.createFollowUp({
        prospectId: d.prospectId,
        draftId: d.id,
        companyName: d.companyName,
        recipientEmail: d.recipientEmail,
        gmailThreadId: d.gmailThreadId,
        reason: `Follow up on "${d.subject}"`,
        generateWithAi: true,
      });
      await onRefresh();
      setTab('follow_ups');
      setStatusBanner(`Created AI follow-up suggestion for ${d.companyName}.`);
    } finally {
      setCreatingFollowUpFor(null);
    }
  };

  const handleDownloadAttachment = async (
    messageId: string,
    attachmentId: string,
    filename: string,
    mimeType: string,
  ) => {
    const blob = await auraApi.downloadGmailAttachment(messageId, attachmentId, filename, mimeType);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const matchedProspectForMessage = useMemo(() => {
    if (!selectedMessage) return null;
    const fromLower = selectedMessage.from.toLowerCase();
    const toLower = selectedMessage.to.toLowerCase();
    return (
      prospects.find(
        (p) =>
          (p.contactEmail &&
            (fromLower.includes(p.contactEmail.toLowerCase()) ||
              toLower.includes(p.contactEmail.toLowerCase()))) ||
          (p.normalizedDomain &&
            (fromLower.includes(`@${p.normalizedDomain}`) ||
              toLower.includes(`@${p.normalizedDomain}`))),
      ) || null
    );
  }, [selectedMessage, prospects]);

  const filteredGmailMessages = useMemo(() => {
    return gmailMessages.filter((m) => (!unreadOnly ? true : m.isUnread));
  }, [gmailMessages, unreadOnly]);

  const navTabs: Array<{
    id: OutreachTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: LayoutGrid },
    { id: 'inbox', label: 'Inbox', icon: Inbox },
    { id: 'sent', label: 'Sent', icon: Send, count: sentDrafts.length },
    { id: 'drafts', label: 'Drafts', icon: Mail, count: draftItems.length },
    { id: 'starred', label: 'Starred', icon: Star },
    { id: 'follow_ups', label: 'Follow-ups', icon: Clock, count: pendingFollowUps.length },
    { id: 'failed', label: 'Failed / Outbox', icon: AlertTriangle, count: failedDrafts.length },
  ];

  const renderGmailNotConnectedCard = (contextLabel: string) => (
    <div className="p-8 rounded-xl border border-neutral-200 bg-white text-center space-y-3">
      <Mail className="w-8 h-8 text-orange-600 mx-auto" />
      <h3 className="text-base font-semibold text-black">Connect Gmail to view {contextLabel}</h3>
      <p className="text-xs text-neutral-600 max-w-md mx-auto leading-relaxed">
        AURA reads and sends real messages through the official Google Gmail API. Authorize your Gmail account to view your live mailbox.
      </p>
      <button
        type="button"
        onClick={onConnectGmail}
        className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
      >
        Connect Gmail Account
      </button>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header & Gmail Connection Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-semibold text-black tracking-tight">
            Outreach &amp; Email Workspace
          </h2>
          <p className="text-xs sm:text-sm text-neutral-600 mt-1">
            Compose AI-personalized emails, manage drafts and follow-ups, and sync live Gmail conversations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAssistant((v) => !v)}
            className={`px-3.5 py-2 min-h-[40px] rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              showAssistant
                ? 'border-orange-600 bg-orange-50 text-orange-700'
                : 'border-neutral-300 bg-white text-black hover:border-orange-600'
            }`}
          >
            <Bot className="w-3.5 h-3.5 text-orange-600" />
            <span>AI Email Assistant</span>
          </button>

          {gmailConnected && (
            <button
              type="button"
              disabled={syncingReplies}
              onClick={handleSyncReplies}
              className="px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:border-orange-600 hover:bg-orange-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-orange-600 ${syncingReplies ? 'animate-spin' : ''}`} />
              <span>{syncingReplies ? 'Syncing...' : 'Sync Replies'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenComposer({ prospect: null, draft: null, prefill: null })}
            className="px-4 py-2 min-h-[40px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <MailPlus className="w-3.5 h-3.5" />
            <span>Compose Email</span>
          </button>
        </div>
      </div>

      {/* Gmail Status Bar */}
      <div className="p-3.5 sm:p-4 rounded-xl border border-neutral-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-2.5 text-xs min-w-0">
          {gmailConnected ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-orange-600 shrink-0 mt-0.5 sm:mt-0" />
              <div className="min-w-0 break-words">
                <span className="font-semibold text-black">Gmail Connected</span>
                {gmailEmail && <span className="text-neutral-600 ml-1.5 break-all">({gmailEmail})</span>}
              </div>
            </>
          ) : (
            <>
              <Clock className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5 sm:mt-0" />
              <div className="min-w-0 break-words">
                <span className="font-semibold text-black">Gmail Not Connected</span>
                <span className="text-neutral-600 ml-1.5">
                  — Connect your Google Gmail account to send emails and read live replies.
                </span>
              </div>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {gmailConnected ? (
            <>
              <button
                type="button"
                onClick={onConnectGmail}
                className="px-3 py-2 min-h-[38px] rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:border-orange-600 hover:bg-orange-50 cursor-pointer"
              >
                Reconnect / Switch
              </button>
              <button
                type="button"
                onClick={onDisconnectGmail}
                className="px-3 py-2 min-h-[38px] rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:border-orange-600 hover:bg-orange-50 inline-flex items-center gap-1 cursor-pointer"
              >
                <Unplug className="w-3.5 h-3.5 text-orange-600" />
                <span>Disconnect</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onConnectGmail}
              className="px-3.5 py-2 min-h-[38px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
            >
              Connect Gmail
            </button>
          )}
        </div>
      </div>

      {statusBanner && (
        <div className="p-3.5 rounded-xl border border-orange-300 bg-orange-50 text-xs font-medium text-black break-words">
          {statusBanner}
        </div>
      )}

      {gmailError && (
        <div className="p-3.5 rounded-xl border border-orange-500 bg-orange-50 text-xs font-medium text-orange-800 flex flex-wrap items-center justify-between gap-2">
          <span className="break-words">{gmailError}</span>
          {/gmail|reconnect|authoriz|scope|expired|session/i.test(gmailError) && (
            <button
              type="button"
              onClick={() => {
                setGmailError(null);
                void onConnectGmail().catch((err) =>
                  setGmailError(err instanceof Error ? err.message : 'Unable to reconnect Gmail.'),
                );
              }}
              className="px-3 py-1.5 min-h-[36px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium shrink-0 cursor-pointer"
            >
              Reconnect Gmail
            </button>
          )}
        </div>
      )}

      {/* Workspace Grid: Left/Top Sub-Nav + Center Workspace + Right AI Assistant */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Sub-Nav: horizontal scrollable tabs on mobile/tablet, vertical rail on lg+ */}
        <div className="lg:col-span-2 rounded-xl border border-neutral-200 bg-white p-2 flex lg:flex-col gap-1 overflow-x-auto">
          {navTabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setSelectedMessage(null);
                  setSelectedThread(null);
                }}
                className={`shrink-0 whitespace-nowrap lg:w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[40px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-orange-600 text-white'
                    : 'text-black hover:bg-orange-50 hover:text-orange-700'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-white' : 'text-orange-600'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded ${
                      active ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-700'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Center Main Content */}
        <div className={`${showAssistant ? 'lg:col-span-7' : 'lg:col-span-10'} space-y-5 min-w-0`}>
          {/* OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  { label: 'Emails Sent', value: sentDrafts.length, target: 'sent' as OutreachTab },
                  { label: 'Active Drafts', value: draftItems.length, target: 'drafts' as OutreachTab },
                  { label: 'Pending Follow-ups', value: pendingFollowUps.length, target: 'follow_ups' as OutreachTab },
                  {
                    label: 'Replies Received',
                    value: prospects.filter((p) => p.outreachStatus === OutreachStatus.REPLY_RECEIVED).length,
                    target: 'inbox' as OutreachTab,
                  },
                  { label: 'Failed / Outbox', value: failedDrafts.length, target: 'failed' as OutreachTab },
                  { label: 'Uncontacted Prospects', value: uncontactedProspects.length, target: 'overview' as OutreachTab },
                ].map((stat) => (
                  <button
                    key={stat.label}
                    type="button"
                    onClick={() => setTab(stat.target)}
                    className="text-left p-4 rounded-xl border border-neutral-200 bg-white hover:border-orange-500 cursor-pointer"
                  >
                    <p className="text-xs text-neutral-600">{stat.label}</p>
                    <p className="text-2xl font-mono tabular-nums font-semibold text-black mt-1.5">
                      {stat.value}
                    </p>
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
                <div className="px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-black">
                    Uncontacted Companies Ready for Outreach ({uncontactedProspects.length})
                  </h3>
                </div>
                {uncontactedProspects.length === 0 ? (
                  <div className="p-6 text-xs text-neutral-600">
                    All saved prospects currently have outreach drafts or sent messages. Run Opportunity Discovery to find more companies.
                  </div>
                ) : (
                  <div className="divide-y divide-neutral-200">
                    {uncontactedProspects.slice(0, 6).map((p) => (
                      <div key={p.id} className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onSelectProspect(p)}
                            className="text-sm font-medium text-black hover:text-orange-600 text-left cursor-pointer"
                          >
                            {p.companyName}
                          </button>
                          <p className="text-xs text-neutral-600 truncate">
                            Score: {p.score}/100 · {p.recommendedService || 'General'} ·{' '}
                            {p.contactEmail || 'Manual email needed'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenComposer({ prospect: p })}
                          className="self-start sm:self-auto px-3.5 py-2 min-h-[38px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium shrink-0 cursor-pointer"
                        >
                          Outreach
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* INBOX / SENT / STARRED GMAIL VIEWS */}
          {(tab === 'inbox' || tab === 'sent' || tab === 'starred') && (
            <div className="space-y-4">
              {!gmailConnected ? (
                renderGmailNotConnectedCard(
                  tab === 'inbox' ? 'your Inbox' : tab === 'sent' ? 'Sent Emails' : 'Starred Emails',
                )
              ) : (
                <>
                  {/* Search & Filter Toolbar */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void loadMailbox(tab);
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <div className="relative flex-1 min-w-[180px]">
                      <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={`Search Gmail ${tab}...`}
                        className="w-full h-10 pl-8 pr-3 rounded-lg border border-neutral-300 bg-white text-black text-xs focus:outline-none focus:ring-2 focus:ring-orange-600"
                      />
                    </div>
                    {tab === 'inbox' && (
                      <label className="inline-flex items-center gap-1.5 px-3 h-10 rounded-lg border border-neutral-300 bg-white text-xs text-black cursor-pointer">
                        <input
                          type="checkbox"
                          checked={unreadOnly}
                          onChange={(e) => setUnreadOnly(e.target.checked)}
                          className="accent-orange-600"
                        />
                        <span>Unread only</span>
                      </label>
                    )}
                    <button
                      type="submit"
                      className="h-10 px-3.5 rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:border-orange-600 cursor-pointer"
                    >
                      Search
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadMailbox(tab)}
                      className="h-10 min-w-[40px] px-3 rounded-lg border border-neutral-300 bg-white text-black text-xs hover:border-orange-600 inline-flex items-center justify-center cursor-pointer"
                      aria-label="Refresh mailbox"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-orange-600 ${gmailLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </form>

                  {/* Message List or Selected Thread Reader */}
                  {selectedThread && selectedMessage ? (
                    <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
                      <div className="px-3.5 sm:px-5 py-3.5 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-2 bg-neutral-50">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedThread(null);
                            setSelectedMessage(null);
                          }}
                          className="min-h-[36px] text-xs font-medium text-orange-600 hover:underline cursor-pointer"
                        >
                          ← Back to {tab}
                        </button>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const replyAddr = selectedMessage.replyTo || selectedMessage.from;
                              const emailMatch = replyAddr.match(/<([^>]+)>/)?.[1] || replyAddr;
                              onOpenComposer({
                                prospect: matchedProspectForMessage,
                                prefill: {
                                  to: emailMatch.includes('@') ? emailMatch.trim() : '',
                                  subject: selectedMessage.subject.startsWith('Re:')
                                    ? selectedMessage.subject
                                    : `Re: ${selectedMessage.subject}`,
                                  companyName: matchedProspectForMessage?.companyName || selectedMessage.subject,
                                  threadId: selectedMessage.threadId,
                                  inReplyTo: selectedMessage.messageIdHeader || null,
                                  referencesHeader:
                                    selectedMessage.referencesHeader || selectedMessage.messageIdHeader || null,
                                  purpose: 'Follow-up Email',
                                },
                              });
                            }}
                            className="px-3 py-1.5 min-h-[38px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Reply className="w-3.5 h-3.5" />
                            <span>Reply</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onOpenComposer({
                                prefill: {
                                  to: '',
                                  subject: `Fwd: ${selectedMessage.subject}`,
                                  body: `\n\n---------- Forwarded message ----------\nFrom: ${selectedMessage.from}\nDate: ${selectedMessage.date}\nSubject: ${selectedMessage.subject}\n\n${selectedMessage.bodyText}`,
                                  companyName: 'Forwarded Email',
                                  purpose: 'General Business Introduction',
                                },
                              });
                            }}
                            className="px-3 py-1.5 min-h-[38px] rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:border-orange-600 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Forward className="w-3.5 h-3.5 text-orange-600" />
                            <span>Forward</span>
                          </button>
                        </div>
                      </div>

                      <div className="p-3.5 sm:p-5 space-y-5">
                        <h3 className="text-base sm:text-lg font-semibold text-black break-words">{selectedThread.subject}</h3>
                        {threadLoading ? (
                          <p className="text-xs text-neutral-600">Loading thread...</p>
                        ) : (
                          <div className="space-y-4">
                            {selectedThread.messages.map((m) => (
                              <div key={m.id} className="p-3.5 sm:p-4 rounded-xl border border-neutral-200 bg-white space-y-3">
                                <div className="flex flex-wrap items-start justify-between gap-2 text-xs pb-2 border-b border-neutral-200">
                                  <div className="min-w-0">
                                    <p className="font-semibold text-black break-all">{m.from}</p>
                                    <p className="text-neutral-600 break-all">To: {m.to}{m.cc ? ` · CC: ${m.cc}` : ''}</p>
                                  </div>
                                  <span className="text-neutral-500 font-mono text-[11px]">{m.date}</span>
                                </div>
                                {m.bodyHtml ? (
                                  <div
                                    className="text-sm text-black leading-relaxed overflow-x-auto max-w-full break-words [&_img]:max-w-full [&_img]:h-auto [&_table]:max-w-full [&_a]:text-orange-600 [&_a]:underline [&_p]:mb-2"
                                    dangerouslySetInnerHTML={{ __html: sanitizeEmailHtmlClient(m.bodyHtml) }}
                                  />
                                ) : (
                                  <p className="text-sm text-black whitespace-pre-wrap break-words leading-relaxed">
                                    {m.bodyText}
                                  </p>
                                )}
                                {m.attachments.length > 0 && (
                                  <div className="pt-2 border-t border-neutral-200 flex flex-wrap gap-2">
                                    {m.attachments.map((att) => (
                                      <button
                                        key={att.attachmentId}
                                        type="button"
                                        onClick={() =>
                                          void handleDownloadAttachment(
                                            m.id,
                                            att.attachmentId,
                                            att.filename,
                                            att.mimeType,
                                          )
                                        }
                                        className="px-2.5 py-1.5 min-h-[36px] rounded border border-neutral-300 bg-neutral-50 text-xs text-black hover:border-orange-600 inline-flex items-center gap-1.5 cursor-pointer"
                                      >
                                        <Paperclip className="w-3 h-3 text-orange-600 shrink-0" />
                                        <span className="truncate max-w-[180px]">{att.filename}</span>
                                        <Download className="w-3 h-3 text-neutral-500 shrink-0" />
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
                      {gmailLoading ? (
                        <div className="p-8 text-center text-xs text-neutral-600">
                          Loading live messages from Gmail...
                        </div>
                      ) : filteredGmailMessages.length === 0 ? (
                        <div className="p-8 text-center text-xs text-neutral-600">
                          No messages found in Gmail {tab}.
                        </div>
                      ) : (
                        <div className="divide-y divide-neutral-200">
                          {filteredGmailMessages.map((msg) => (
                            <div
                              key={msg.id}
                              className={`px-3.5 sm:px-4 py-3 flex items-start gap-2.5 hover:bg-orange-50/50 ${
                                msg.isUnread ? 'bg-orange-50/20' : ''
                              }`}
                            >
                              <button
                                type="button"
                                onClick={(e) => void handleToggleStar(msg, e)}
                                aria-label={msg.isStarred ? 'Unstar message' : 'Star message'}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded text-neutral-400 hover:text-orange-600 shrink-0 cursor-pointer"
                              >
                                <Star
                                  className={`w-4 h-4 ${
                                    msg.isStarred ? 'fill-orange-500 text-orange-500' : ''
                                  }`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleOpenMessage(msg)}
                                className="flex-1 min-w-0 text-left cursor-pointer py-0.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <p className={`text-xs truncate ${msg.isUnread ? 'font-bold text-black' : 'font-medium text-black'}`}>
                                    {tab === 'sent' ? `To: ${msg.to}` : msg.from}
                                  </p>
                                  <span className="text-[11px] font-mono text-neutral-500 shrink-0">
                                    {msg.internalDateMs
                                      ? new Date(msg.internalDateMs).toLocaleDateString()
                                      : ''}
                                  </span>
                                </div>
                                <p className={`text-sm truncate ${msg.isUnread ? 'font-semibold text-black' : 'text-black'}`}>
                                  {msg.subject}
                                </p>
                                <p className="text-xs text-neutral-600 truncate mt-0.5">{msg.snippet}</p>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* AURA Logged Sent History inside Sent Tab */}
              {tab === 'sent' && (
                <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-black">
                      AURA Sent Outreach Log ({sentDrafts.length})
                    </h3>
                  </div>
                  {sentDrafts.length === 0 ? (
                    <div className="p-6 text-xs text-neutral-600">
                      No outreach emails sent from AURA yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-neutral-200">
                      {sentDrafts.map((d) => (
                        <div key={d.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-black truncate">
                              {d.companyName} — {d.subject}
                            </p>
                            <p className="text-xs text-neutral-600 truncate">
                              To: {d.recipientEmail} · Sent {d.sentAt ? new Date(d.sentAt).toLocaleString() : ''}
                              {d.sentFromEmail ? ` from ${d.sentFromEmail}` : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={creatingFollowUpFor === d.id}
                            onClick={() => void handleCreateAiFollowUp(d)}
                            className="self-start sm:self-auto px-3 py-2 min-h-[38px] rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:border-orange-600 hover:bg-orange-50 shrink-0 cursor-pointer"
                          >
                            {creatingFollowUpFor === d.id ? 'Generating...' : 'Suggest Follow-up'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* DRAFTS */}
          {tab === 'drafts' && (
            <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-black">Saved Drafts ({draftItems.length})</h3>
              </div>
              {draftItems.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <p className="text-sm font-medium text-black">No saved drafts yet</p>
                  <p className="text-xs text-neutral-600">
                    Click Outreach on any prospect or Compose Email to create an AI-personalized draft.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-neutral-200">
                  {draftItems.map((d) => (
                    <div key={d.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-black truncate">{d.companyName}</p>
                          {d.gmailDraftId && (
                            <span className="text-[11px] font-medium text-orange-600">Synced to Gmail</span>
                          )}
                        </div>
                        <p className="text-xs font-medium text-black truncate mt-0.5">{d.subject}</p>
                        <p className="text-xs text-neutral-600 truncate">
                          To: {d.recipientEmail || 'Recipient not set'} · Updated {new Date(d.updatedAt).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const matched = prospects.find((p) => p.id === d.prospectId) || null;
                            onOpenComposer({ prospect: matched, draft: d });
                          }}
                          className="px-3.5 py-2 min-h-[38px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
                        >
                          Open in Composer
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmDraft(d)}
                          aria-label={`Delete draft for ${d.companyName}`}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-neutral-300 text-neutral-600 hover:text-orange-700 hover:border-orange-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* FOLLOW-UPS */}
          {tab === 'follow_ups' && (
            <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-black">
                  Follow-up Queue ({followUps.length})
                </h3>
                <span className="text-xs text-neutral-600">
                  Explicit review required before sending any follow-up
                </span>
              </div>
              {followUps.length === 0 ? (
                <div className="p-8 text-center text-xs text-neutral-600">
                  No follow-ups queued yet. Open Sent emails and click &ldquo;Suggest Follow-up&rdquo; to create one.
                </div>
              ) : (
                <div className="divide-y divide-neutral-200">
                  {followUps.map((f) => (
                    <div key={f.id} className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-black break-words">{f.companyName}</p>
                          <p className="text-xs text-neutral-600 break-words">
                            To: {f.recipientEmail || 'Unset'} · Due: {f.dueDate || 'Soon'} · Status:{' '}
                            <span className="font-medium text-orange-600">{f.status}</span>
                          </p>
                          <p className="text-xs text-neutral-700 mt-1 break-words">{f.reason}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {f.status !== 'DISMISSED' && f.status !== 'SENT' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await auraApi.updateFollowUp(f.id, { status: 'APPROVED' });
                                await onRefresh();
                                const matched = prospects.find((p) => p.id === f.prospectId) || null;
                                onOpenComposer({
                                  prospect: matched,
                                  prefill: {
                                    to: f.recipientEmail,
                                    subject: f.suggestedSubject,
                                    body: f.suggestedBody,
                                    companyName: f.companyName,
                                    threadId: f.gmailThreadId,
                                    purpose: 'Follow-up Email',
                                  },
                                });
                              }}
                              className="px-3 py-1.5 min-h-[38px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
                            >
                              Approve &amp; Compose
                            </button>
                          )}
                          {f.status === 'PENDING' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await auraApi.updateFollowUp(f.id, { status: 'DISMISSED' });
                                await onRefresh();
                              }}
                              className="px-3 py-1.5 min-h-[38px] rounded-lg border border-neutral-300 bg-white text-black text-xs cursor-pointer"
                            >
                              Dismiss
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await auraApi.deleteFollowUp(f.id);
                              await onRefresh();
                            }}
                            aria-label="Delete follow-up"
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-neutral-300 text-neutral-600 hover:text-orange-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-neutral-200 bg-neutral-50 text-xs">
                        <p className="font-semibold text-black mb-1 break-words">{f.suggestedSubject}</p>
                        <p className="text-neutral-700 whitespace-pre-wrap break-words">{f.suggestedBody}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* FAILED / OUTBOX */}
          {tab === 'failed' && (
            <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-black">
                  Failed Sends / Outbox ({failedDrafts.length})
                </h3>
              </div>
              {failedDrafts.length === 0 ? (
                <div className="p-8 text-center text-xs text-neutral-600">
                  No failed outreach sends.
                </div>
              ) : (
                <div className="divide-y divide-neutral-200">
                  {failedDrafts.map((d) => (
                    <div key={d.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-black break-words">{d.companyName} — {d.subject}</p>
                        <p className="text-xs text-neutral-600 break-all">To: {d.recipientEmail}</p>
                        {d.errorMessage && (
                          <p className="text-xs font-medium text-orange-700 mt-1 break-words">
                            Error: {d.errorMessage}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const matched = prospects.find((p) => p.id === d.prospectId) || null;
                            onOpenComposer({ prospect: matched, draft: d });
                          }}
                          className="px-3.5 py-2 min-h-[38px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
                        >
                          Fix &amp; Retry
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmDraft(d)}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-neutral-300 text-neutral-600 hover:text-orange-700 cursor-pointer"
                          aria-label="Delete failed draft"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Prospect Outreach Status Quick Table / Mobile Cards */}
          {tab === 'overview' && prospects.length > 0 && (
            <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200">
                <h3 className="text-sm font-semibold text-black">Prospect Outreach Pipeline</h3>
              </div>

              {/* Mobile card list */}
              <div className="md:hidden divide-y divide-neutral-200">
                {prospects.slice(0, 8).map((p) => (
                  <div key={p.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectProspect(p)}
                        className="text-sm font-medium text-black hover:text-orange-600 text-left truncate block max-w-full cursor-pointer"
                      >
                        {p.companyName}
                      </button>
                      <p className="text-xs text-orange-600 font-medium mt-0.5">
                        {OUTREACH_STATUS_LABELS[p.outreachStatus] || p.outreachStatus}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenComposer({ prospect: p })}
                      className="px-3 py-1.5 min-h-[38px] rounded-lg border border-neutral-300 bg-white text-xs font-medium text-black hover:border-orange-600 hover:bg-orange-50 shrink-0 cursor-pointer"
                    >
                      Outreach
                    </button>
                  </div>
                ))}
              </div>

              {/* Desktop / Tablet table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-600">
                      <th className="py-2.5 px-4 font-medium">Company</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200">
                    {prospects.slice(0, 8).map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 px-4 font-medium text-black">
                          <button
                            type="button"
                            onClick={() => onSelectProspect(p)}
                            className="hover:text-orange-600 cursor-pointer text-left"
                          >
                            {p.companyName}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 text-orange-600 font-medium">
                          {OUTREACH_STATUS_LABELS[p.outreachStatus] || p.outreachStatus}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => onOpenComposer({ prospect: p })}
                            className="px-2.5 py-1.5 min-h-[34px] rounded border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 cursor-pointer"
                          >
                            Outreach
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Right AI Email Assistant */}
        {showAssistant && (
          <div className="lg:col-span-3">
            <OutreachAiAssistant
              selectedMessage={selectedMessage}
              matchedProspect={matchedProspectForMessage}
              onOpenComposerWithDraft={(prefill, matched) =>
                onOpenComposer({ prospect: matched, prefill })
              }
            />
          </div>
        )}
      </div>

      {/* Delete Draft Confirmation Modal */}
      {deleteConfirmDraft && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 space-y-4">
            <h4 className="text-base font-semibold text-black">
              Delete draft for {deleteConfirmDraft.companyName}?
            </h4>
            <p className="text-xs text-neutral-600">
              This removes the saved outreach draft &ldquo;{deleteConfirmDraft.subject}&rdquo; from your workspace.
            </p>
            <div className="flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteConfirmDraft(null)}
                className="px-4 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = deleteConfirmDraft.id;
                  setDeleteConfirmDraft(null);
                  await auraApi.deleteOutreach(id);
                  await onRefresh();
                }}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
              >
                Delete Draft
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

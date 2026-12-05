import React, { useState } from 'react';
import { Bot, Send, Sparkles } from 'lucide-react';
import { GmailMessageDetail, Prospect } from '../../shared/types';
import { auraApi } from '../../services/api';
import { ComposerPrefill } from './EmailComposerModal';

interface OutreachAiAssistantProps {
  selectedMessage: GmailMessageDetail | null;
  matchedProspect: Prospect | null;
  onOpenComposerWithDraft: (prefill: ComposerPrefill, prospect?: Prospect | null) => void;
}

export const OutreachAiAssistant: React.FC<OutreachAiAssistantProps> = ({
  selectedMessage,
  matchedProspect,
  onOpenComposerWithDraft,
}) => {
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState<string>('');
  const [suggestedDraft, setSuggestedDraft] = useState<{ subject: string; body: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runAction = async (
    action:
      | 'summarize_email'
      | 'suggest_reply'
      | 'draft_follow_up'
      | 'extract_actions'
      | 'main_points'
      | 'find_uncontacted'
      | 'ask',
    customPrompt?: string,
  ) => {
    setBusy(true);
    setError(null);
    setSuggestedDraft(null);
    try {
      const externalText = selectedMessage
        ? `From: ${selectedMessage.from}\nTo: ${selectedMessage.to}\nSubject: ${selectedMessage.subject}\nBody:\n${selectedMessage.bodyText}`
        : '';

      const res = await auraApi.aiAssistOutreach({
        action,
        subject: selectedMessage?.subject || '',
        prompt: customPrompt ?? prompt,
        prospectId: matchedProspect?.id,
        externalEmailText: externalText,
      });

      setOutput(res.text);
      if ((action === 'suggest_reply' || action === 'draft_follow_up') && res.body) {
        setSuggestedDraft({
          subject: res.subject || `Re: ${selectedMessage?.subject || 'Following up'}`,
          body: res.body,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI assistant request failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="rounded-xl border border-neutral-200 bg-white p-4 space-y-4">
      <div className="flex items-center gap-2">
        <Bot className="w-4 h-4 text-orange-600 shrink-0" />
        <div>
          <h3 className="text-sm font-semibold text-black">AURA Email Assistant</h3>
          <p className="text-[11px] text-neutral-600">
            {selectedMessage
              ? `Context: "${selectedMessage.subject}"`
              : 'Select an email or ask about outreach'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-1.5 text-xs">
        <button
          type="button"
          disabled={busy || !selectedMessage}
          onClick={() => runAction('summarize_email')}
          className="px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 disabled:opacity-40 text-left cursor-pointer"
        >
          Summarize Email
        </button>
        <button
          type="button"
          disabled={busy || !selectedMessage}
          onClick={() => runAction('suggest_reply')}
          className="px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 disabled:opacity-40 text-left cursor-pointer"
        >
          Suggest Reply
        </button>
        <button
          type="button"
          disabled={busy || !selectedMessage}
          onClick={() => runAction('extract_actions')}
          className="px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 disabled:opacity-40 text-left cursor-pointer"
        >
          Extract Actions
        </button>
        <button
          type="button"
          disabled={busy || !selectedMessage}
          onClick={() => runAction('main_points')}
          className="px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 disabled:opacity-40 text-left cursor-pointer"
        >
          Main Points
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => runAction('draft_follow_up')}
          className="px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 disabled:opacity-40 text-left cursor-pointer"
        >
          Draft Follow-up
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => runAction('find_uncontacted')}
          className="px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 disabled:opacity-40 text-left cursor-pointer"
        >
          Uncontacted Leads
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!prompt.trim()) return;
          void runAction('ask', prompt);
        }}
        className="flex items-center gap-2"
      >
        <label htmlFor="outreach-ai-prompt" className="sr-only">
          Ask AURA Email Assistant
        </label>
        <input
          id="outreach-ai-prompt"
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask AURA about this thread or outreach..."
          className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-xs focus:outline-none focus:ring-2 focus:ring-orange-600"
        />
        <button
          type="submit"
          disabled={busy || !prompt.trim()}
          aria-label="Send to Email Assistant"
          className="h-10 min-w-[40px] px-3 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-40 text-white text-xs font-medium inline-flex items-center justify-center shrink-0 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>

      {busy && (
        <p className="text-xs text-orange-600 font-medium flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5" />
          <span>Analyzing outreach context...</span>
        </p>
      )}

      {error && (
        <div className="p-3 rounded-lg border border-orange-400 bg-orange-50 text-xs text-orange-800 break-words">
          {error}
        </div>
      )}

      {output && (
        <div className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50 space-y-3">
          <p className="text-xs text-black whitespace-pre-wrap break-words leading-relaxed">{output}</p>
          {suggestedDraft && (
            <button
              type="button"
              onClick={() => {
                const replyAddress = selectedMessage?.replyTo || selectedMessage?.from || '';
                const emailMatch = replyAddress.match(/<([^>]+)>/)?.[1] || replyAddress;
                onOpenComposerWithDraft(
                  {
                    to: emailMatch.includes('@') ? emailMatch.trim() : '',
                    subject: suggestedDraft.subject,
                    body: suggestedDraft.body,
                    companyName: matchedProspect?.companyName || selectedMessage?.subject || 'Reply',
                    threadId: selectedMessage?.threadId || null,
                    inReplyTo: selectedMessage?.messageIdHeader || null,
                    referencesHeader: selectedMessage?.referencesHeader || selectedMessage?.messageIdHeader || null,
                    purpose: 'Follow-up Email',
                  },
                  matchedProspect,
                );
              }}
              className="w-full py-2.5 px-3 min-h-[40px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
            >
              Open Suggested Email in Composer
            </button>
          )}
        </div>
      )}
    </aside>
  );
};

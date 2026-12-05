import React, { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  CheckCircle2,
  History,
  MessageSquarePlus,
  RotateCcw,
  Send,
  ShieldAlert,
  Trash2,
  Wrench,
} from 'lucide-react';
import { ChatMessage, ChatSession, TaskItem } from '../shared/types';
import { auraApi } from '../services/api';

interface ChatPageProps {
  sessions: ChatSession[];
  activeSessionId: string;
  messages: ChatMessage[];
  tasks: TaskItem[];
  onSelectSession: (sessionId: string) => Promise<void>;
  onCreateSession: () => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenApproval: (task: TaskItem) => void;
}

const PROMPT_SUGGESTIONS = [
  'Score my saved prospects for AI automation and list the top 3 with supporting evidence.',
  'Find B2B SaaS companies in Bengaluru, India via Crustdata for website modernization.',
  'Research razorpay.com using Olostep and summarize verified facts and automation opportunities.',
  'Explain 3 practical ways B2B SaaS startups automate customer onboarding.',
];

export const ChatPage: React.FC<ChatPageProps> = ({
  sessions,
  activeSessionId,
  messages,
  tasks,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
  onRefresh,
  onOpenApproval,
}) => {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [showMobileHistory, setShowMobileHistory] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, pendingPrompt, sending, activeSessionId]);

  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const activeSession = sessions.find((s) => s.id === activeSessionId);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setPendingPrompt(trimmed);
    setError(null);
    setLastFailedPrompt(null);
    try {
      await auraApi.sendChat(trimmed, activeSessionId);
      setInput('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach AURA agent.');
      setLastFailedPrompt(trimmed);
    } finally {
      setSending(false);
      setPendingPrompt(null);
    }
  };

  const handleClear = async () => {
    await auraApi.clearChat(activeSessionId);
    await onRefresh();
  };

  const handleSelectThread = async (sessionId: string) => {
    setShowMobileHistory(false);
    await onSelectSession(sessionId);
  };

  return (
    <div className="flex flex-col md:flex-row h-[calc(100dvh-11.5rem)] md:h-[calc(100dvh-10rem)] min-h-[420px] rounded-xl border border-neutral-200 bg-white overflow-hidden">
      {/* Chat History Sidebar */}
      <aside
        className={`${
          showMobileHistory ? 'flex' : 'hidden'
        } md:flex md:w-72 shrink-0 flex-col border-b md:border-b-0 md:border-r border-neutral-200 bg-white`}
        aria-label="Chat History"
      >
        <div className="p-3 sm:p-4 border-b border-neutral-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-orange-600" />
            <h2 className="text-sm font-semibold text-black">Chat History</h2>
          </div>
          <button
            type="button"
            onClick={async () => {
              setShowMobileHistory(false);
              await onCreateSession();
            }}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1.5 max-h-60 md:max-h-none">
          {sessions.length === 0 ? (
            <div className="p-4 text-center text-xs text-neutral-500">
              No saved conversations yet. Send a message to begin.
            </div>
          ) : (
            sessions.map((s) => {
              const isActive = s.id === activeSessionId;
              return (
                <div
                  key={s.id}
                  className={`group flex items-start justify-between gap-2 p-2.5 rounded-lg border transition-colors ${
                    isActive
                      ? 'bg-orange-50 border-orange-300 text-black'
                      : 'bg-white border-transparent hover:border-neutral-200 hover:bg-neutral-50 text-black'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectThread(s.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <p
                      className={`text-xs font-semibold truncate ${
                        isActive ? 'text-orange-700' : 'text-black'
                      }`}
                    >
                      {s.title || 'New Chat'}
                    </p>
                    <p className="text-[11px] text-neutral-600 truncate mt-0.5">
                      {(s.preview || 'Empty conversation').replace(/[*_`#]+/g, '')}
                    </p>
                    <p className="text-[10px] text-neutral-500 mt-1 font-mono tabular-nums">
                      {s.messageCount} msg{s.messageCount === 1 ? '' : 's'} ·{' '}
                      {new Date(s.updatedAt).toLocaleDateString()}
                    </p>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete chat ${s.title}`}
                    onClick={() => onDeleteSession(s.id)}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded text-neutral-400 hover:text-orange-700 hover:bg-orange-100/70 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Conversation Pane */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Chat Subheader */}
        <div className="px-3 sm:px-4 lg:px-6 py-3 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-2 bg-white">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-black truncate">
              {activeSession?.title || 'AURA Gemini Orchestrator'}
            </h2>
            <p className="text-xs text-neutral-600 truncate hidden sm:block">
              Answers general questions directly and invokes Crustdata, Olostep, and prospect scoring tools on demand.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowMobileHistory((v) => !v)}
              className="md:hidden min-h-[40px] px-3 py-1.5 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-black hover:border-orange-600 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-orange-600" />
              <span>History ({sessions.length})</span>
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClear}
                className="min-h-[40px] px-3 py-1.5 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-black hover:border-orange-600 hover:text-orange-600 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear thread</span>
                <span className="sm:hidden">Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Message List */}
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-3.5 sm:p-5 lg:p-6 space-y-5 bg-neutral-50/50">
          {messages.length === 0 && !pendingPrompt ? (
            <div className="max-w-2xl mx-auto py-8">
              <h3 className="text-lg font-semibold text-black mb-2">
                What would you like AURA to answer or research?
              </h3>
              <p className="text-sm text-neutral-600 mb-6">
                Ask any general question or run live company discovery via Crustdata and web research via Olostep. All conversations are saved automatically in Chat History.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {PROMPT_SUGGESTIONS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendMessage(prompt)}
                    className="text-left p-4 rounded-xl border border-neutral-200 bg-white hover:border-orange-600 hover:bg-orange-50/50 transition-colors text-xs text-black leading-relaxed cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const linkedTask = msg.approvalTaskId ? taskMap.get(msg.approvalTaskId) : undefined;
              const isRetryableError =
                msg.role === 'assistant' &&
                msg.content.startsWith('I encountered an issue while processing your request:');
              const precedingUserMsg =
                isRetryableError && idx > 0 && messages[idx - 1].role === 'user'
                  ? messages[idx - 1].content
                  : null;
              return (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-3xl w-full min-w-0 rounded-xl p-3.5 sm:p-4 ${
                      msg.role === 'user'
                        ? 'bg-orange-600 text-white ml-4 sm:ml-12'
                        : 'bg-white border border-neutral-200 text-black mr-2 sm:mr-6'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 mb-2 text-xs">
                      <span className={`font-semibold ${msg.role === 'user' ? 'text-white' : 'text-black'}`}>
                        {msg.role === 'user' ? 'You' : 'AURA Agent'}
                      </span>
                      <span className={`font-mono tabular-nums ${msg.role === 'user' ? 'text-orange-100' : 'text-neutral-500'}`}>
                        {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>

                    {/* Tool Execution Trace */}
                    {msg.role === 'assistant' && msg.toolCalls.length > 0 && (
                      <div className="mb-3 space-y-1.5 pb-3 border-b border-neutral-200">
                        {msg.toolCalls.map((tc, tcIdx) => (
                          <div
                            key={tcIdx}
                            className="flex items-start gap-2 text-xs text-neutral-700"
                          >
                            <Wrench className="w-3.5 h-3.5 mt-0.5 shrink-0 text-orange-600" />
                            <div className="min-w-0">
                              <span className="font-mono font-medium text-black">
                                {tc.toolName}
                              </span>{' '}
                              <span aria-hidden="true">·</span>{' '}
                              <span className="font-medium text-orange-600">
                                {tc.status}
                              </span>
                              <p className="text-neutral-600 mt-0.5 break-words">{tc.summary}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Markdown Body */}
                    <div
                      className={`prose prose-sm max-w-none break-words [&_pre]:overflow-x-auto [&_pre]:max-w-full [&_pre]:p-2.5 [&_pre]:rounded-lg [&_table]:block [&_table]:overflow-x-auto [&_a]:break-all ${
                        msg.role === 'user'
                          ? 'prose-invert text-white'
                          : 'text-black prose-headings:text-black prose-strong:text-black prose-a:text-orange-600'
                      }`}
                    >
                      <Markdown remarkPlugins={[remarkGfm]}>{msg.content}</Markdown>
                    </div>

                    {/* Inline Approval Card */}
                    {linkedTask && (
                      <div className="mt-4 p-4 rounded-lg border border-orange-300 bg-orange-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          {linkedTask.status === 'NEEDS_APPROVAL' ? (
                            <ShieldAlert className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <p className="text-xs font-semibold text-black">
                              {linkedTask.title}
                            </p>
                            <p className="text-xs text-neutral-700">
                              Status: {linkedTask.status}
                            </p>
                          </div>
                        </div>
                        {linkedTask.status === 'NEEDS_APPROVAL' && (
                          <button
                            type="button"
                            onClick={() => onOpenApproval(linkedTask)}
                            className="px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                          >
                            Review &amp; Approve
                          </button>
                        )}
                      </div>
                    )}

                    {/* Inline Retry for transient AI errors */}
                    {precedingUserMsg && (
                      <div className="mt-3 pt-3 border-t border-neutral-200 flex items-center justify-end">
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => sendMessage(precedingUserMsg)}
                          className="px-3 py-1.5 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-black hover:border-orange-600 hover:text-orange-600 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Retry Request</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {pendingPrompt && (
            <div className="flex justify-end">
              <div className="max-w-3xl w-full min-w-0 rounded-xl p-3.5 sm:p-4 bg-orange-600 text-white ml-4 sm:ml-12">
                <div className="flex items-center justify-between gap-3 mb-2 text-xs text-orange-100">
                  <span className="font-semibold text-white">You</span>
                  <span className="font-mono">Sending...</span>
                </div>
                <p className="text-sm text-white break-words">{pendingPrompt}</p>
              </div>
            </div>
          )}

          {sending && (
            <div className="max-w-xl p-4 rounded-xl border border-neutral-200 bg-white text-xs text-neutral-700">
              AURA is thinking and validating connected tools...
            </div>
          )}

          {error && (
            <div className="p-4 rounded-xl border border-orange-300 bg-orange-50 flex flex-wrap items-center justify-between gap-3 text-xs text-black">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-orange-600 shrink-0" />
                <span className="break-words">{error}</span>
              </div>
              {lastFailedPrompt && (
                <button
                  type="button"
                  onClick={() => sendMessage(lastFailedPrompt)}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-orange-600 text-white hover:bg-orange-700 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="p-3 sm:p-4 border-t border-neutral-200 bg-white flex items-center gap-2 sm:gap-3"
        >
          <label htmlFor="chat-prompt-input" className="sr-only">
            Ask AURA
          </label>
          <input
            id="chat-prompt-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending}
            placeholder="Ask AURA, discover companies, or research sites..."
            className="flex-1 min-w-0 h-11 px-3.5 sm:px-4 rounded-lg border border-neutral-300 bg-white text-sm text-black placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-orange-600"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="h-11 px-3.5 sm:px-5 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};

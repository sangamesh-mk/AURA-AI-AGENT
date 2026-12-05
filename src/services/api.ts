import {
  ActivityLogEntry,
  AiPersonalizationResult,
  ChatMessage,
  ChatSession,
  DashboardStats,
  FollowUpItem,
  GmailMessageDetail,
  GmailMessageSummary,
  GmailThreadDetail,
  IntegrationProvider,
  IntegrationStatusView,
  MemoryCategory,
  MemoryEntry,
  OutreachDraft,
  OutreachOverviewStats,
  Prospect,
  ProspectCommunication,
  TaskItem,
  UserProfile,
  WorkflowConfig,
} from '../shared/types';
import { getAuthBearerToken, getInMemoryGmailToken } from '../firebase/auth';

const LONG_RUNNING_API_PREFIXES = [
  '/api/chat',
  '/api/research',
  '/api/opportunities/discover',
  '/api/outreach/generate',
  '/api/outreach/ai-assist',
];

async function apiFetch<T>(
  path: string,
  options: RequestInit & {
    includeGmailToken?: boolean;
    allowHtmlRetry?: boolean;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const canRetry = method === 'GET' || options.allowHtmlRetry === true;
  const maxAttempts = canRetry ? 2 : 1;
  const defaultTimeout = LONG_RUNNING_API_PREFIXES.some((prefix) => path.startsWith(prefix))
    ? 45_000
    : 25_000;
  const timeoutMs = options.timeoutMs ?? defaultTimeout;

  const {
    includeGmailToken: _includeGmail,
    allowHtmlRetry: _allowHtmlRetry,
    timeoutMs: _timeoutMs,
    ...fetchInit
  } = options;

  for (let attempt = 0; attempt < maxAttempts + 1; attempt++) {
    const token = await getAuthBearerToken();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (options.includeGmailToken) {
      const gmailToken = getInMemoryGmailToken();
      if (gmailToken) {
        headers['X-Gmail-Access-Token'] = gmailToken;
      }
    }

    let resp: Response;
    try {
      resp = await fetch(path, {
        ...fetchInit,
        signal: options.signal ?? AbortSignal.timeout(timeoutMs),
        headers,
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      if (isTimeout && attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      if (isTimeout) {
        throw new Error('The request timed out while waiting for the server. Please retry.');
      }
      throw err instanceof Error ? err : new Error('Network request failed.');
    }

    const rawText = await resp.text();
    let parsedBody: unknown = null;
    if (rawText) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        parsedBody = null;
      }
    }

    const looksLikeHtml = rawText.trimStart().startsWith('<');
    if (looksLikeHtml && attempt + 1 < maxAttempts) {
      await new Promise((r) => setTimeout(r, 450));
      continue;
    }

    const wasDbRecovered =
      resp.status === 503 &&
      parsedBody !== null &&
      typeof parsedBody === 'object' &&
      'recovered' in parsedBody &&
      (parsedBody as { recovered?: unknown }).recovered === true;
    if (wasDbRecovered && attempt === 0) {
      await new Promise((r) => setTimeout(r, 300));
      continue;
    }

    if (!resp.ok) {
      const errMessage =
        parsedBody &&
        typeof parsedBody === 'object' &&
        'error' in parsedBody &&
        typeof (parsedBody as { error?: unknown }).error === 'string'
          ? (parsedBody as { error: string }).error
          : looksLikeHtml
            ? `Server returned an unexpected HTML response (HTTP ${resp.status}). Please retry in a moment.`
            : `Request failed (${resp.status})`;
      throw new Error(errMessage);
    }

    if (parsedBody === null) {
      if (looksLikeHtml) {
        throw new Error(
          'The preview proxy returned an HTML page instead of JSON (your session or request may have timed out). Please refresh the page and retry.',
        );
      }
      throw new Error('Server returned an invalid empty response.');
    }

    return parsedBody as T;
  }

  throw new Error('Request failed after retry.');
}

export const auraApi = {
  getMe: () =>
    apiFetch<{ profile: UserProfile; stats: DashboardStats; activity: ActivityLogEntry[] }>('/api/me'),

  updateMe: (patch: Partial<UserProfile>) =>
    apiFetch<{ profile: UserProfile }>('/api/me', {
      method: 'PATCH',
      allowHtmlRetry: true,
      body: JSON.stringify(patch),
    }),

  exportAccount: async () => {
    const token = await getAuthBearerToken();
    const resp = await fetch('/api/me/export', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!resp.ok) throw new Error('Export failed');
    return resp.blob();
  },

  deleteAccount: () => apiFetch<{ deleted: boolean }>('/api/me', { method: 'DELETE' }),

  hydrateWorkspace: (payload: {
    profile?: Partial<UserProfile> & { clearedSamples?: boolean };
    prospects?: Prospect[];
    chatSessions?: ChatSession[];
    chatMessages?: ChatMessage[];
    activity?: ActivityLogEntry[];
    outreachDrafts?: OutreachDraft[];
    followUps?: FollowUpItem[];
    communications?: ProspectCommunication[];
  }) =>
    apiFetch<{
      hydrated: boolean;
      profile: UserProfile;
      stats: DashboardStats;
      prospects: Prospect[];
      sessions: ChatSession[];
      outreachDrafts: OutreachDraft[];
      followUps: FollowUpItem[];
      communications: ProspectCommunication[];
    }>('/api/workspace/hydrate', {
      method: 'POST',
      allowHtmlRetry: true,
      body: JSON.stringify(payload),
    }),

  listChatSessions: () => apiFetch<{ sessions: ChatSession[] }>('/api/chat/sessions'),
  createChatSession: (title?: string) =>
    apiFetch<{ session: ChatSession }>('/api/chat/sessions', {
      method: 'POST',
      body: JSON.stringify({ title }),
    }),
  deleteChatSession: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/chat/sessions/${id}`, { method: 'DELETE' }),

  getChat: (sessionId = 'default') =>
    apiFetch<{ messages: ChatMessage[]; sessionId: string }>(
      `/api/chat?sessionId=${encodeURIComponent(sessionId)}`,
    ),
  sendChat: (message: string, sessionId = 'default') =>
    apiFetch<{
      userMessage: ChatMessage;
      assistantMessage: ChatMessage;
      task: TaskItem;
      session?: ChatSession | null;
    }>('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ message, sessionId }),
    }),
  clearChat: (sessionId?: string) =>
    apiFetch<{ cleared: boolean }>(
      sessionId ? `/api/chat?sessionId=${encodeURIComponent(sessionId)}` : '/api/chat',
      { method: 'DELETE' },
    ),

  discoverOpportunities: (payload: {
    country: string;
    region: string;
    industry: string;
    companySize: string;
    keywords: string;
    recommendedService: string;
    limit: number;
  }) =>
    apiFetch<{
      configured: boolean;
      message?: string;
      creditsEstimated?: number;
      discovered: Prospect[];
    }>('/api/opportunities/discover', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runResearch: (payload: {
    companyName: string;
    websiteUrl: string;
    question: string;
    saveAsProspect: boolean;
    recommendedService: string;
  }) =>
    apiFetch<{
      configured: boolean;
      message?: string;
      sourceUrls?: string[];
      report?: {
        summary: string;
        industry: string;
        verifiedFacts: string[];
        observedSignals: string[];
        aiHypotheses: string[];
      };
      prospect?: Prospect | null;
    }>('/api/research', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listProspects: (params?: Record<string, string>) => {
    const qs = params ? `?${new URLSearchParams(params).toString()}` : '';
    return apiFetch<{ prospects: Prospect[] }>(`/api/prospects${qs}`);
  },
  createProspect: (payload: Record<string, unknown>) =>
    apiFetch<{ prospect: Prospect; deduplicated: boolean }>('/api/prospects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateProspect: (id: string, patch: Record<string, unknown>) =>
    apiFetch<{ prospect: Prospect }>(`/api/prospects/${id}`, {
      method: 'PATCH',
      allowHtmlRetry: true,
      body: JSON.stringify(patch),
    }),
  deleteProspect: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/prospects/${id}`, { method: 'DELETE' }),
  clearSampleProspects: () =>
    apiFetch<{ removed: number }>('/api/prospects/clear-samples', { method: 'POST' }),
  exportProspectsCsv: async () => {
    const token = await getAuthBearerToken();
    const resp = await fetch('/api/prospects/export/csv', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!resp.ok) throw new Error('CSV export failed');
    return resp.blob();
  },

  listOutreach: () =>
    apiFetch<{
      drafts: OutreachDraft[];
      followUps: FollowUpItem[];
      communications: ProspectCommunication[];
    }>('/api/outreach'),
  getOutreachOverview: () =>
    apiFetch<{ overview: OutreachOverviewStats }>('/api/outreach/overview', {
      includeGmailToken: true,
    }),
  createOutreach: (payload: Record<string, unknown>) =>
    apiFetch<{ draft: OutreachDraft }>('/api/outreach', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateOutreach: (payload: {
    prospectId?: string;
    companyName?: string;
    purpose?: string;
    tone?: string;
    length?: 'Short' | 'Medium' | 'Detailed';
    customInstructions?: string;
    createDraft?: boolean;
  }) =>
    apiFetch<{ draft: OutreachDraft | null; personalization: AiPersonalizationResult }>(
      '/api/outreach/generate',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  aiAssistOutreach: (payload: {
    action:
      | 'improve'
      | 'shorten'
      | 'professional'
      | 'change_tone'
      | 'fix_grammar'
      | 'summarize_email'
      | 'suggest_reply'
      | 'draft_follow_up'
      | 'extract_actions'
      | 'main_points'
      | 'find_uncontacted'
      | 'ask';
    subject?: string;
    body?: string;
    tone?: string;
    prompt?: string;
    prospectId?: string;
    externalEmailText?: string;
  }) =>
    apiFetch<{
      text: string;
      subject?: string;
      body?: string;
      uncontactedIds?: string[];
    }>('/api/outreach/ai-assist', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateOutreach: (id: string, patch: Record<string, unknown>) =>
    apiFetch<{ draft: OutreachDraft }>(`/api/outreach/${id}`, {
      method: 'PATCH',
      allowHtmlRetry: true,
      body: JSON.stringify(patch),
    }),
  deleteOutreach: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/outreach/${id}`, { method: 'DELETE' }),
  sendOutreach: (id: string, expectedMailbox?: string) =>
    apiFetch<{ sent: boolean; messageId: string; threadId?: string; draft: OutreachDraft }>(
      `/api/outreach/${id}/send`,
      {
        method: 'POST',
        includeGmailToken: true,
        body: JSON.stringify({ confirmed: true, expectedMailbox }),
      },
    ),
  recordSentOutreach: (
    id: string,
    payload: {
      messageId: string;
      threadId?: string | null;
      sentFromEmail?: string;
      gmailDraftId?: string | null;
    },
  ) =>
    apiFetch<{ sent: boolean; messageId: string; threadId?: string; draft: OutreachDraft }>(
      `/api/outreach/${id}/record-sent`,
      {
        method: 'POST',
        allowHtmlRetry: true,
        body: JSON.stringify({ confirmed: true, ...payload }),
      },
    ),

  listFollowUps: () => apiFetch<{ followUps: FollowUpItem[] }>('/api/outreach/follow-ups'),
  createFollowUp: (payload: Record<string, unknown>) =>
    apiFetch<{ followUp: FollowUpItem }>('/api/outreach/follow-ups', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateFollowUp: (id: string, patch: Record<string, unknown>) =>
    apiFetch<{ followUp: FollowUpItem }>(`/api/outreach/follow-ups/${id}`, {
      method: 'PATCH',
      allowHtmlRetry: true,
      body: JSON.stringify(patch),
    }),
  deleteFollowUp: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/outreach/follow-ups/${id}`, { method: 'DELETE' }),
  listCommunications: (prospectId?: string) =>
    apiFetch<{ communications: ProspectCommunication[] }>(
      `/api/outreach/communications${prospectId ? `?prospectId=${encodeURIComponent(prospectId)}` : ''}`,
    ),

  getGmailStatus: () =>
    apiFetch<{ connected: boolean; gmailEmail: string | null; messagesTotal?: number; threadsTotal?: number }>(
      '/api/outreach/gmail/status',
      { includeGmailToken: true },
    ),
  listGmailMessages: (params: {
    box?: 'inbox' | 'sent' | 'starred' | 'all';
    q?: string;
    pageToken?: string;
    maxResults?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.box) qs.set('box', params.box);
    if (params.q) qs.set('q', params.q);
    if (params.pageToken) qs.set('pageToken', params.pageToken);
    if (params.maxResults) qs.set('maxResults', String(params.maxResults));
    return apiFetch<{ messages: GmailMessageSummary[]; nextPageToken?: string }>(
      `/api/outreach/gmail/messages?${qs.toString()}`,
      { includeGmailToken: true },
    );
  },
  getGmailMessage: (id: string) =>
    apiFetch<{ message: GmailMessageDetail }>(
      `/api/outreach/gmail/messages/${encodeURIComponent(id)}`,
      { includeGmailToken: true },
    ),
  setGmailStarred: (id: string, starred: boolean) =>
    apiFetch<{ ok: boolean; starred: boolean }>(
      `/api/outreach/gmail/messages/${encodeURIComponent(id)}/star`,
      {
        method: 'POST',
        includeGmailToken: true,
        body: JSON.stringify({ starred }),
      },
    ),
  markGmailRead: (id: string, read: boolean) =>
    apiFetch<{ ok: boolean; read: boolean }>(
      `/api/outreach/gmail/messages/${encodeURIComponent(id)}/read`,
      {
        method: 'POST',
        includeGmailToken: true,
        body: JSON.stringify({ read }),
      },
    ),
  downloadGmailAttachment: async (
    messageId: string,
    attachmentId: string,
    filename: string,
    mimeType: string,
  ) => {
    const token = await getAuthBearerToken();
    const gmailToken = getInMemoryGmailToken();
    const qs = new URLSearchParams({ filename, mimeType });
    const resp = await fetch(
      `/api/outreach/gmail/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}?${qs.toString()}`,
      {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(gmailToken ? { 'X-Gmail-Access-Token': gmailToken } : {}),
        },
      },
    );
    if (!resp.ok) throw new Error('Failed to download attachment.');
    return resp.blob();
  },
  getGmailThread: (threadId: string) =>
    apiFetch<{ thread: GmailThreadDetail }>(
      `/api/outreach/gmail/threads/${encodeURIComponent(threadId)}`,
      { includeGmailToken: true },
    ),
  syncDraftToGmail: (draftId: string) =>
    apiFetch<{ draft: OutreachDraft; gmailDraftId: string }>('/api/outreach/gmail/sync-draft', {
      method: 'POST',
      includeGmailToken: true,
      body: JSON.stringify({ draftId }),
    }),
  sendGmailReply: (payload: {
    to: string;
    cc?: string;
    bcc?: string;
    subject: string;
    body: string;
    bodyHtml?: string;
    threadId: string;
    inReplyTo?: string;
    references?: string;
    prospectId?: string;
  }) =>
    apiFetch<{ sent: boolean; messageId: string; threadId?: string }>('/api/outreach/gmail/reply', {
      method: 'POST',
      includeGmailToken: true,
      body: JSON.stringify({ confirmed: true, ...payload }),
    }),
  syncGmailReplies: () =>
    apiFetch<{ synced: boolean; matchedReplies: number }>('/api/outreach/gmail/sync-replies', {
      method: 'POST',
      includeGmailToken: true,
      body: JSON.stringify({}),
    }),

  listTasks: () => apiFetch<{ tasks: TaskItem[] }>('/api/tasks'),
  createTask: (payload: { title: string; description: string; priority: 'LOW' | 'MEDIUM' | 'HIGH' }) =>
    apiFetch<{ task: TaskItem }>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  approveTask: (id: string) =>
    apiFetch<{ task: TaskItem }>(`/api/tasks/${id}/approve`, {
      method: 'POST',
      includeGmailToken: true,
    }),
  rejectTask: (id: string) => apiFetch<{ task: TaskItem }>(`/api/tasks/${id}/reject`, { method: 'POST' }),
  cancelTask: (id: string) => apiFetch<{ task: TaskItem }>(`/api/tasks/${id}/cancel`, { method: 'POST' }),
  retryTask: (id: string) => apiFetch<{ task: TaskItem }>(`/api/tasks/${id}/retry`, { method: 'POST' }),

  listWorkflows: () => apiFetch<{ workflows: WorkflowConfig[] }>('/api/workflows'),
  createWorkflow: (payload: Record<string, unknown>) =>
    apiFetch<{ workflow: WorkflowConfig }>('/api/workflows', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateWorkflow: (id: string, patch: Record<string, unknown>) =>
    apiFetch<{ workflow: WorkflowConfig }>(`/api/workflows/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteWorkflow: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/workflows/${id}`, { method: 'DELETE' }),
  triggerWorkflow: (id: string, approved: boolean) =>
    apiFetch<{ requiresApproval: boolean; task?: TaskItem; workflow?: WorkflowConfig; result?: { ok: boolean; status: number; output: string } }>(
      `/api/workflows/${id}/trigger`,
      {
        method: 'POST',
        body: JSON.stringify({ approved }),
      },
    ),

  listIntegrations: () =>
    apiFetch<{ integrations: IntegrationStatusView[] }>('/api/integrations', {
      includeGmailToken: true,
    }),
  saveIntegration: (provider: IntegrationProvider, config: Record<string, string>) =>
    apiFetch<{ ok: boolean; status: string }>(`/api/integrations/${provider}`, {
      method: 'PUT',
      body: JSON.stringify(config),
    }),
  testIntegration: (provider: IntegrationProvider) =>
    apiFetch<{ ok: boolean; message: string }>(`/api/integrations/${provider}/test`, {
      method: 'POST',
    }),
  clearIntegration: (provider: IntegrationProvider) =>
    apiFetch<{ cleared: boolean }>(`/api/integrations/${provider}`, { method: 'DELETE' }),

  listMemories: (category?: MemoryCategory) =>
    apiFetch<{ memories: MemoryEntry[] }>(`/api/memories${category ? `?category=${category}` : ''}`),
  createMemory: (payload: { category: MemoryCategory; title: string; content: string }) =>
    apiFetch<{ memory: MemoryEntry }>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMemory: (id: string, patch: Partial<MemoryEntry>) =>
    apiFetch<{ memory: MemoryEntry }>(`/api/memories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteMemory: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/memories/${id}`, { method: 'DELETE' }),
};

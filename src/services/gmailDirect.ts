import { EmailAttachmentMeta } from '../shared/types';
import { buildRawMimeMessageWeb } from '../utils/mimeBuilder';

export class DirectGmailError extends Error {
  readonly code: 'AUTH' | 'API' | 'NETWORK';

  constructor(message: string, code: 'AUTH' | 'API' | 'NETWORK') {
    super(message);
    this.name = 'DirectGmailError';
    this.code = code;
  }
}

async function gmailDirectFetch<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  if (!accessToken) {
    throw new DirectGmailError(
      'Your Gmail authorization is missing or expired. Click Reconnect Gmail to continue.',
      'AUTH',
    );
  }

  let resp: Response;
  try {
    resp = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
      ...init,
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...((init.headers as Record<string, string>) || {}),
      },
    });
  } catch (err) {
    const msg =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
        ? 'Direct connection to Gmail timed out.'
        : 'Unable to reach Gmail directly from browser.';
    throw new DirectGmailError(msg, 'NETWORK');
  }

  if (resp.status === 401 || resp.status === 403) {
    throw new DirectGmailError(
      'Gmail authorization expired or lacks send/draft permission. Please reconnect Gmail.',
      'AUTH',
    );
  }
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new DirectGmailError(`Gmail API rejected request (${resp.status}): ${errText.slice(0, 220)}`, 'API');
  }
  if (resp.status === 204) {
    return undefined as T;
  }
  return (await resp.json()) as T;
}

export async function getGmailProfileDirect(
  accessToken: string,
): Promise<{ emailAddress: string; messagesTotal?: number; threadsTotal?: number }> {
  return gmailDirectFetch(accessToken, '/profile');
}

export async function sendEmailDirect(params: {
  accessToken: string;
  to: string;
  subject: string;
  body: string;
  from?: string;
  cc?: string;
  bcc?: string;
  bodyHtml?: string;
  threadId?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
  attachments?: EmailAttachmentMeta[];
}): Promise<{ messageId: string; threadId?: string }> {
  const raw = buildRawMimeMessageWeb(params.to, params.subject, params.body, {
    from: params.from,
    cc: params.cc,
    bcc: params.bcc,
    bodyHtml: params.bodyHtml,
    inReplyTo: params.inReplyTo,
    references: params.references,
    attachments: params.attachments,
  });

  const data = await gmailDirectFetch<{ id: string; threadId?: string }>(
    params.accessToken,
    '/messages/send',
    {
      method: 'POST',
      body: JSON.stringify({
        raw,
        ...(params.threadId ? { threadId: params.threadId } : {}),
      }),
    },
  );

  return {
    messageId: data.id,
    threadId: data.threadId,
  };
}

export async function syncDraftDirect(params: {
  accessToken: string;
  gmailDraftId?: string | null;
  to: string;
  subject: string;
  body: string;
  from?: string;
  cc?: string;
  bcc?: string;
  bodyHtml?: string;
  threadId?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
  attachments?: EmailAttachmentMeta[];
}): Promise<{ id: string; messageId?: string; threadId?: string }> {
  const raw = buildRawMimeMessageWeb(params.to || '', params.subject || '(No Subject)', params.body || '', {
    from: params.from,
    cc: params.cc,
    bcc: params.bcc,
    bodyHtml: params.bodyHtml,
    inReplyTo: params.inReplyTo,
    references: params.references,
    attachments: params.attachments,
  });

  if (params.gmailDraftId) {
    const res = await gmailDirectFetch<{ id: string; message?: { id?: string; threadId?: string } }>(
      params.accessToken,
      `/drafts/${encodeURIComponent(params.gmailDraftId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          id: params.gmailDraftId,
          message: {
            raw,
            ...(params.threadId ? { threadId: params.threadId } : {}),
          },
        }),
      },
    );
    return {
      id: res.id,
      messageId: res.message?.id,
      threadId: res.message?.threadId,
    };
  }

  const res = await gmailDirectFetch<{ id: string; message?: { id?: string; threadId?: string } }>(
    params.accessToken,
    '/drafts',
    {
      method: 'POST',
      body: JSON.stringify({
        message: {
          raw,
          ...(params.threadId ? { threadId: params.threadId } : {}),
        },
      }),
    },
  );
  return {
    id: res.id,
    messageId: res.message?.id,
    threadId: res.message?.threadId,
  };
}

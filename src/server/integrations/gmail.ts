import {
  EmailAttachmentMeta,
  GmailAttachmentRef,
  GmailMessageDetail,
  GmailMessageSummary,
  GmailThreadDetail,
} from '../../shared/types';
import { sanitizeEmailHeader, sanitizeEmailHtml } from '../domain/security';

export interface GmailSendParams {
  accessToken: string;
  to: string;
  subject: string;
  body: string;
  cc?: string;
  bcc?: string;
  from?: string;
  bodyHtml?: string;
  threadId?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
  attachments?: EmailAttachmentMeta[];
}

export interface GmailSendResult {
  messageId: string;
  threadId?: string;
}

export interface GmailListMessagesParams {
  accessToken: string;
  q?: string;
  labelIds?: string[];
  maxResults?: number;
  pageToken?: string;
}

export interface GmailListMessagesResult {
  messages: GmailMessageSummary[];
  nextPageToken?: string;
}

export interface GmailProfileResult {
  emailAddress: string;
  messagesTotal?: number;
  threadsTotal?: number;
}

export interface GmailClient {
  getProfile(accessToken: string): Promise<GmailProfileResult>;
  listMessages(params: GmailListMessagesParams): Promise<GmailListMessagesResult>;
  getMessage(accessToken: string, messageId: string): Promise<GmailMessageDetail>;
  getThread(accessToken: string, threadId: string): Promise<GmailThreadDetail>;
  listDrafts(accessToken: string, maxResults?: number): Promise<Array<{ id: string; message?: GmailMessageDetail }>>;
  createDraft(params: GmailSendParams): Promise<{ id: string; messageId?: string; threadId?: string }>;
  updateDraft(draftId: string, params: GmailSendParams): Promise<{ id: string; messageId?: string; threadId?: string }>;
  deleteDraft(accessToken: string, draftId: string): Promise<void>;
  sendDraft(accessToken: string, draftId: string): Promise<GmailSendResult>;
  sendEmail(params: GmailSendParams): Promise<GmailSendResult>;
  setMessageStarred(accessToken: string, messageId: string, starred: boolean): Promise<void>;
  markMessageRead(accessToken: string, messageId: string, read: boolean): Promise<void>;
  getAttachment(accessToken: string, messageId: string, attachmentId: string): Promise<{ dataBase64: string; size: number }>;
}

function encodeBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

function encodeMimeHeaderWord(value: string): string {
  const safe = sanitizeEmailHeader(value);
  if (/^[\x20-\x7E]*$/.test(safe)) {
    return safe;
  }
  return `=?UTF-8?B?${Buffer.from(safe, 'utf8').toString('base64')}?=`;
}

function wrapBase64(b64: string): string {
  return b64.replace(/(.{76})/g, '$1\r\n');
}

export function buildRawMimeMessage(
  to: string,
  subject: string,
  body: string,
  options?: {
    from?: string;
    cc?: string;
    bcc?: string;
    bodyHtml?: string;
    inReplyTo?: string | null;
    references?: string | null;
    attachments?: EmailAttachmentMeta[];
  },
): string {
  const headers: string[] = [];
  if (options?.from) {
    headers.push(`From: ${sanitizeEmailHeader(options.from)}`);
  }
  headers.push(`To: ${sanitizeEmailHeader(to)}`);
  if (options?.cc && options.cc.trim()) {
    headers.push(`Cc: ${sanitizeEmailHeader(options.cc)}`);
  }
  if (options?.bcc && options.bcc.trim()) {
    headers.push(`Bcc: ${sanitizeEmailHeader(options.bcc)}`);
  }
  headers.push(`Subject: ${encodeMimeHeaderWord(subject)}`);
  if (options?.inReplyTo && options.inReplyTo.trim()) {
    headers.push(`In-Reply-To: ${sanitizeEmailHeader(options.inReplyTo)}`);
  }
  if (options?.references && options.references.trim()) {
    headers.push(`References: ${sanitizeEmailHeader(options.references)}`);
  }
  headers.push('MIME-Version: 1.0');

  const safeHtml = options?.bodyHtml ? sanitizeEmailHtml(options.bodyHtml) : '';
  const attachmentsWithData = (options?.attachments || []).filter((a) => Boolean(a.base64Data));

  let mimeBody = '';
  if (attachmentsWithData.length > 0) {
    const mixedBoundary = `----aura_mixed_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    headers.push(`Content-Type: multipart/mixed; boundary="${mixedBoundary}"`);

    const parts: string[] = [];
    if (safeHtml) {
      const altBoundary = `----aura_alt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      parts.push(
        [
          `--${mixedBoundary}`,
          `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
          '',
          `--${altBoundary}`,
          'Content-Type: text/plain; charset="UTF-8"',
          'Content-Transfer-Encoding: base64',
          '',
          wrapBase64(Buffer.from(body, 'utf8').toString('base64')),
          '',
          `--${altBoundary}`,
          'Content-Type: text/html; charset="UTF-8"',
          'Content-Transfer-Encoding: base64',
          '',
          wrapBase64(Buffer.from(safeHtml, 'utf8').toString('base64')),
          '',
          `--${altBoundary}--`,
        ].join('\r\n'),
      );
    } else {
      parts.push(
        [
          `--${mixedBoundary}`,
          'Content-Type: text/plain; charset="UTF-8"',
          'Content-Transfer-Encoding: base64',
          '',
          wrapBase64(Buffer.from(body, 'utf8').toString('base64')),
        ].join('\r\n'),
      );
    }

    for (const att of attachmentsWithData) {
      const safeName = sanitizeEmailHeader(att.filename).replace(/"/g, "'");
      const safeMime = sanitizeEmailHeader(att.mimeType || 'application/octet-stream');
      const cleanB64 = String(att.base64Data || '').replace(/^data:[^;]+;base64,/, '');
      parts.push(
        [
          `--${mixedBoundary}`,
          `Content-Type: ${safeMime}; name="${safeName}"`,
          'Content-Transfer-Encoding: base64',
          `Content-Disposition: attachment; filename="${safeName}"`,
          '',
          wrapBase64(cleanB64),
        ].join('\r\n'),
      );
    }

    parts.push(`--${mixedBoundary}--`);
    mimeBody = parts.join('\r\n');
  } else if (safeHtml) {
    const altBoundary = `----aura_alt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    headers.push(`Content-Type: multipart/alternative; boundary="${altBoundary}"`);
    mimeBody = [
      `--${altBoundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64(Buffer.from(body, 'utf8').toString('base64')),
      '',
      `--${altBoundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64(Buffer.from(safeHtml, 'utf8').toString('base64')),
      '',
      `--${altBoundary}--`,
    ].join('\r\n');
  } else {
    headers.push('Content-Type: text/plain; charset="UTF-8"');
    mimeBody = body;
  }

  const fullMime = `${headers.join('\r\n')}\r\n\r\n${mimeBody}`;
  return encodeBase64Url(fullMime);
}

interface RawGmailPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: Array<{ name?: string; value?: string }>;
  body?: { attachmentId?: string; size?: number; data?: string };
  parts?: RawGmailPart[];
}

interface RawGmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: RawGmailPart;
}

function getHeader(headers: Array<{ name?: string; value?: string }> | undefined, key: string): string {
  if (!headers) return '';
  const target = key.toLowerCase();
  return headers.find((h) => (h.name || '').toLowerCase() === target)?.value || '';
}

function extractParts(part: RawGmailPart | undefined, acc: {
  text: string[];
  html: string[];
  attachments: GmailAttachmentRef[];
}): void {
  if (!part) return;
  const mime = (part.mimeType || '').toLowerCase();
  if (part.filename && part.body?.attachmentId) {
    acc.attachments.push({
      attachmentId: part.body.attachmentId,
      filename: part.filename,
      mimeType: part.mimeType || 'application/octet-stream',
      size: Number(part.body.size || 0),
    });
  } else if (mime === 'text/plain' && part.body?.data) {
    acc.text.push(decodeBase64Url(part.body.data).toString('utf8'));
  } else if (mime === 'text/html' && part.body?.data) {
    acc.html.push(decodeBase64Url(part.body.data).toString('utf8'));
  }

  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      extractParts(child, acc);
    }
  }
}

function parseRawGmailMessage(raw: RawGmailMessage): GmailMessageDetail {
  const headers = raw.payload?.headers;
  const labelIds = raw.labelIds || [];
  const acc = { text: [] as string[], html: [] as string[], attachments: [] as GmailAttachmentRef[] };
  extractParts(raw.payload, acc);

  const rawHtml = acc.html.join('\n');
  const sanitizedHtml = sanitizeEmailHtml(rawHtml);
  const plain = acc.text.join('\n').trim() ||
    (sanitizedHtml ? sanitizedHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : raw.snippet || '');

  return {
    id: raw.id,
    threadId: raw.threadId,
    labelIds,
    snippet: raw.snippet || '',
    from: getHeader(headers, 'From'),
    to: getHeader(headers, 'To'),
    cc: getHeader(headers, 'Cc') || undefined,
    subject: getHeader(headers, 'Subject') || '(No Subject)',
    date: getHeader(headers, 'Date') || (raw.internalDate ? new Date(Number(raw.internalDate)).toISOString() : ''),
    internalDateMs: Number(raw.internalDate || 0),
    isUnread: labelIds.includes('UNREAD'),
    isStarred: labelIds.includes('STARRED'),
    hasAttachments: acc.attachments.length > 0,
    replyTo: getHeader(headers, 'Reply-To') || undefined,
    messageIdHeader: getHeader(headers, 'Message-ID') || getHeader(headers, 'Message-Id') || undefined,
    referencesHeader: getHeader(headers, 'References') || undefined,
    bodyText: plain,
    bodyHtml: sanitizedHtml,
    attachments: acc.attachments,
  };
}

export class LiveGmailClient implements GmailClient {
  private fetchImpl: typeof fetch;

  constructor(fetchImpl: typeof fetch = fetch) {
    this.fetchImpl = fetchImpl;
  }

  private async gmailFetch<T>(accessToken: string, path: string, init: RequestInit = {}): Promise<T> {
    if (!accessToken) {
      throw new Error('Gmail OAuth access token is required.');
    }
    let resp: Response;
    try {
      resp = await this.fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(15_000),
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          ...((init.headers as Record<string, string>) || {}),
        },
      });
    } catch (err) {
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        throw new Error('Gmail API request timed out. Please retry.');
      }
      throw err;
    }

    if (resp.status === 401 || resp.status === 403) {
      throw new Error(
        'Gmail authorization was rejected, expired, or lacks required scopes. Please reconnect Gmail.',
      );
    }
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Gmail API error (${resp.status}): ${errText.slice(0, 240)}`);
    }
    if (resp.status === 204) {
      return undefined as T;
    }
    return (await resp.json()) as T;
  }

  async getProfile(accessToken: string): Promise<GmailProfileResult> {
    return this.gmailFetch<GmailProfileResult>(accessToken, '/profile');
  }

  async listMessages(params: GmailListMessagesParams): Promise<GmailListMessagesResult> {
    const qs = new URLSearchParams();
    qs.set('maxResults', String(Math.min(50, Math.max(1, params.maxResults || 20))));
    if (params.q) qs.set('q', params.q);
    if (params.pageToken) qs.set('pageToken', params.pageToken);
    for (const lbl of params.labelIds || []) {
      qs.append('labelIds', lbl);
    }

    const listData = await this.gmailFetch<{
      messages?: Array<{ id: string; threadId: string }>;
      nextPageToken?: string;
    }>(params.accessToken, `/messages?${qs.toString()}`);

    const stubs = listData.messages || [];
    if (stubs.length === 0) {
      return { messages: [], nextPageToken: listData.nextPageToken };
    }

    const detailed = await Promise.all(
      stubs.slice(0, 25).map(async (stub) => {
        const msg = await this.gmailFetch<RawGmailMessage>(
          params.accessToken,
          `/messages/${encodeURIComponent(stub.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Date`,
        );
        const headers = msg.payload?.headers;
        const labelIds = msg.labelIds || [];
        return {
          id: msg.id,
          threadId: msg.threadId,
          labelIds,
          snippet: msg.snippet || '',
          from: getHeader(headers, 'From'),
          to: getHeader(headers, 'To'),
          cc: getHeader(headers, 'Cc') || undefined,
          subject: getHeader(headers, 'Subject') || '(No Subject)',
          date: getHeader(headers, 'Date') || (msg.internalDate ? new Date(Number(msg.internalDate)).toISOString() : ''),
          internalDateMs: Number(msg.internalDate || 0),
          isUnread: labelIds.includes('UNREAD'),
          isStarred: labelIds.includes('STARRED'),
          hasAttachments: false,
        } satisfies GmailMessageSummary;
      }),
    );

    return { messages: detailed, nextPageToken: listData.nextPageToken };
  }

  async getMessage(accessToken: string, messageId: string): Promise<GmailMessageDetail> {
    const raw = await this.gmailFetch<RawGmailMessage>(
      accessToken,
      `/messages/${encodeURIComponent(messageId)}?format=full`,
    );
    return parseRawGmailMessage(raw);
  }

  async getThread(accessToken: string, threadId: string): Promise<GmailThreadDetail> {
    const data = await this.gmailFetch<{ id: string; messages?: RawGmailMessage[] }>(
      accessToken,
      `/threads/${encodeURIComponent(threadId)}?format=full`,
    );
    const messages = (data.messages || []).map(parseRawGmailMessage);
    return {
      id: data.id,
      subject: messages[0]?.subject || '(No Subject)',
      messages,
    };
  }

  async listDrafts(
    accessToken: string,
    maxResults = 20,
  ): Promise<Array<{ id: string; message?: GmailMessageDetail }>> {
    const data = await this.gmailFetch<{ drafts?: Array<{ id: string }> }>(
      accessToken,
      `/drafts?maxResults=${Math.min(50, maxResults)}`,
    );
    const drafts = data.drafts || [];
    return Promise.all(
      drafts.slice(0, 20).map(async (d) => {
        try {
          const full = await this.gmailFetch<{ id: string; message?: RawGmailMessage }>(
            accessToken,
            `/drafts/${encodeURIComponent(d.id)}?format=full`,
          );
          return {
            id: full.id,
            message: full.message ? parseRawGmailMessage(full.message) : undefined,
          };
        } catch {
          return { id: d.id };
        }
      }),
    );
  }

  async createDraft(params: GmailSendParams): Promise<{ id: string; messageId?: string; threadId?: string }> {
    const raw = buildRawMimeMessage(params.to || '', params.subject || '(No Subject)', params.body || '', {
      from: params.from,
      cc: params.cc,
      bcc: params.bcc,
      bodyHtml: params.bodyHtml,
      inReplyTo: params.inReplyTo,
      references: params.references,
      attachments: params.attachments,
    });
    const res = await this.gmailFetch<{ id: string; message?: { id?: string; threadId?: string } }>(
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

  async updateDraft(
    draftId: string,
    params: GmailSendParams,
  ): Promise<{ id: string; messageId?: string; threadId?: string }> {
    const raw = buildRawMimeMessage(params.to || '', params.subject || '(No Subject)', params.body || '', {
      from: params.from,
      cc: params.cc,
      bcc: params.bcc,
      bodyHtml: params.bodyHtml,
      inReplyTo: params.inReplyTo,
      references: params.references,
      attachments: params.attachments,
    });
    const res = await this.gmailFetch<{ id: string; message?: { id?: string; threadId?: string } }>(
      params.accessToken,
      `/drafts/${encodeURIComponent(draftId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          id: draftId,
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

  async deleteDraft(accessToken: string, draftId: string): Promise<void> {
    await this.gmailFetch<void>(accessToken, `/drafts/${encodeURIComponent(draftId)}`, {
      method: 'DELETE',
    });
  }

  async sendDraft(accessToken: string, draftId: string): Promise<GmailSendResult> {
    const res = await this.gmailFetch<{ id: string; threadId?: string }>(
      accessToken,
      '/drafts/send',
      {
        method: 'POST',
        body: JSON.stringify({ id: draftId }),
      },
    );
    return { messageId: res.id, threadId: res.threadId };
  }

  async sendEmail(params: GmailSendParams): Promise<GmailSendResult> {
    const raw = buildRawMimeMessage(params.to, params.subject, params.body, {
      from: params.from,
      cc: params.cc,
      bcc: params.bcc,
      bodyHtml: params.bodyHtml,
      inReplyTo: params.inReplyTo,
      references: params.references,
      attachments: params.attachments,
    });
    const data = await this.gmailFetch<{ id: string; threadId?: string }>(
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

  async setMessageStarred(accessToken: string, messageId: string, starred: boolean): Promise<void> {
    await this.gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/modify`, {
      method: 'POST',
      body: JSON.stringify(
        starred
          ? { addLabelIds: ['STARRED'], removeLabelIds: [] }
          : { addLabelIds: [], removeLabelIds: ['STARRED'] },
      ),
    });
  }

  async markMessageRead(accessToken: string, messageId: string, read: boolean): Promise<void> {
    await this.gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/modify`, {
      method: 'POST',
      body: JSON.stringify(
        read
          ? { addLabelIds: [], removeLabelIds: ['UNREAD'] }
          : { addLabelIds: ['UNREAD'], removeLabelIds: [] },
      ),
    });
  }

  async getAttachment(
    accessToken: string,
    messageId: string,
    attachmentId: string,
  ): Promise<{ dataBase64: string; size: number }> {
    const data = await this.gmailFetch<{ data: string; size: number }>(
      accessToken,
      `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
    );
    const stdBase64 = decodeBase64Url(data.data || '').toString('base64');
    return {
      dataBase64: stdBase64,
      size: Number(data.size || 0),
    };
  }
}

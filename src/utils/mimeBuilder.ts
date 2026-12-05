import { EmailAttachmentMeta } from '../shared/types';
import { sanitizeEmailHtmlClient } from './emailHtml';

export function sanitizeEmailHeaderClient(value: string): string {
  return String(value || '').replace(/[\r\n\u0000]/g, ' ').trim();
}

export function isValidEmailRecipientList(raw: string): boolean {
  const parts = String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;
  return parts.every((part) => {
    const angleMatch = part.match(/<([^<>]+)>/);
    const addr = (angleMatch ? angleMatch[1] : part).trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(addr);
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function utf8ToBase64(text: string): string {
  const encoder = new TextEncoder();
  return bytesToBase64(encoder.encode(text));
}

export function encodeBase64UrlUtf8(text: string): string {
  return utf8ToBase64(text)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function encodeMimeHeaderWordClient(value: string): string {
  const safe = sanitizeEmailHeaderClient(value);
  if (/^[\x20-\x7E]*$/.test(safe)) {
    return safe;
  }
  return `=?UTF-8?B?${utf8ToBase64(safe)}?=`;
}

function wrapBase64Lines(b64: string): string {
  return b64.replace(/(.{76})/g, '$1\r\n');
}

/**
 * Browser-safe (and Node-compatible) RFC 2822 MIME builder using Web TextEncoder + base64url.
 */
export function buildRawMimeMessageWeb(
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
    headers.push(`From: ${sanitizeEmailHeaderClient(options.from)}`);
  }
  headers.push(`To: ${sanitizeEmailHeaderClient(to)}`);
  if (options?.cc && options.cc.trim()) {
    headers.push(`Cc: ${sanitizeEmailHeaderClient(options.cc)}`);
  }
  if (options?.bcc && options.bcc.trim()) {
    headers.push(`Bcc: ${sanitizeEmailHeaderClient(options.bcc)}`);
  }
  headers.push(`Subject: ${encodeMimeHeaderWordClient(subject)}`);
  if (options?.inReplyTo && options.inReplyTo.trim()) {
    headers.push(`In-Reply-To: ${sanitizeEmailHeaderClient(options.inReplyTo)}`);
  }
  if (options?.references && options.references.trim()) {
    headers.push(`References: ${sanitizeEmailHeaderClient(options.references)}`);
  }
  headers.push('MIME-Version: 1.0');

  const safeHtml = options?.bodyHtml ? sanitizeEmailHtmlClient(options.bodyHtml) : '';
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
          wrapBase64Lines(utf8ToBase64(body)),
          '',
          `--${altBoundary}`,
          'Content-Type: text/html; charset="UTF-8"',
          'Content-Transfer-Encoding: base64',
          '',
          wrapBase64Lines(utf8ToBase64(safeHtml)),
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
          wrapBase64Lines(utf8ToBase64(body)),
        ].join('\r\n'),
      );
    }

    for (const att of attachmentsWithData) {
      const safeName = sanitizeEmailHeaderClient(att.filename).replace(/"/g, "'");
      const safeMime = sanitizeEmailHeaderClient(att.mimeType || 'application/octet-stream');
      const cleanB64 = String(att.base64Data || '').replace(/^data:[^;]+;base64,/, '');
      parts.push(
        [
          `--${mixedBoundary}`,
          `Content-Type: ${safeMime}; name="${safeName}"`,
          'Content-Transfer-Encoding: base64',
          `Content-Disposition: attachment; filename="${safeName}"`,
          '',
          wrapBase64Lines(cleanB64),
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
      wrapBase64Lines(utf8ToBase64(body)),
      '',
      `--${altBoundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64Lines(utf8ToBase64(safeHtml)),
      '',
      `--${altBoundary}--`,
    ].join('\r\n');
  } else {
    headers.push('Content-Type: text/plain; charset="UTF-8"');
    mimeBody = body;
  }

  return encodeBase64UrlUtf8(`${headers.join('\r\n')}\r\n\r\n${mimeBody}`);
}

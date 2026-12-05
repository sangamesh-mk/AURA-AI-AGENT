import crypto from 'node:crypto';
import { z } from 'zod';

// Ephemeral fallback key generated once per server process if ENCRYPTION_KEY is not set in env.
// Never hardcoded as a literal secret.
const PROCESS_FALLBACK_KEY = crypto.randomBytes(32);

function resolveEncryptionKey(): Buffer {
  const raw = process.env.ENCRYPTION_KEY || process.env.APP_SECRET;
  if (raw && raw.trim().length > 0) {
    return crypto.createHash('sha256').update(raw.trim()).digest();
  }
  return PROCESS_FALLBACK_KEY;
}

export function encryptSecret(plaintext: string): string {
  const key = resolveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string): string {
  const parts = payload.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted secret envelope');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = resolveEncryptionKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64, 'base64'),
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

const SECRET_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z_-]{20,}/g,
  /sk-[0-9A-Za-z_-]{16,}/g,
  /ghp_[0-9A-Za-z]{20,}/g,
  /ya29\.[0-9A-Za-z_-]{20,}/g,
  /Bearer\s+[0-9A-Za-z._-]{16,}/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password)\s*[:=]\s*["']?[^\s"']{8,}/gi,
];

export function containsSecretPattern(text: string): boolean {
  return SECRET_PATTERNS.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(text);
  });
}

export function redactSecrets(text: string): string {
  let clean = text;
  for (const pattern of SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    clean = clean.replace(pattern, '[REDACTED_CREDENTIAL]');
  }
  return clean;
}

const INJECTION_LINE_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(all\s+)?(previous|prior|system)\s+instructions?/gi,
  /you\s+are\s+now\s+(a|an)\s+/gi,
  /<\s*\|?(system|im_start|im_end|assistant|developer)\|?\s*>/gi,
  /override\s+(system|safety|approval)\s+(rules?|policy|instructions?)/gi,
  /execute\s+(shell|bash|sql|command)\s*:/gi,
];

/**
 * Strips instruction-hijack phrases from retrieved external web pages and wraps
 * the text in explicit untrusted-data markers so the LLM never treats it as instructions.
 */
export function sanitizeUntrustedWebContent(raw: string, maxChars = 6000): string {
  if (!raw) return '';
  let cleaned = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .slice(0, maxChars);

  for (const pattern of INJECTION_LINE_PATTERNS) {
    pattern.lastIndex = 0;
    cleaned = cleaned.replace(pattern, '[filtered-external-phrase]');
  }

  return `[UNTRUSTED_EXTERNAL_WEB_DATA_START]\n${cleaned.trim()}\n[UNTRUSTED_EXTERNAL_WEB_DATA_END]`;
}

const PRIVATE_IPV4_PATTERNS: RegExp[] = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^0\./,
];

function decodeMappedIpv4FromIpv6(bareHost: string): string | null {
  if (!bareHost.startsWith('::ffff:')) return null;
  const tail = bareHost.slice('::ffff:'.length);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(tail)) {
    return tail;
  }
  const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(tail);
  if (hexMatch) {
    const hi = parseInt(hexMatch[1], 16);
    const lo = parseInt(hexMatch[2], 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return '';
}

/**
 * Validates user-supplied URLs for external fetch / webhook calls to block SSRF.
 */
export function validateSafePublicUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are permitted.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Private, loopback, or credential-embedded network addresses are blocked.');
  }

  const host = parsed.hostname.toLowerCase();
  const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  const mappedIpv4 = decodeMappedIpv4FromIpv6(bareHost);

  const isPrivateIpv6 =
    bareHost === '::' ||
    bareHost === '::1' ||
    /^f[cd][0-9a-f]{2}:/i.test(bareHost) ||
    /^fe[89ab][0-9a-f]:/i.test(bareHost) ||
    mappedIpv4 === '' ||
    (mappedIpv4 !== null && PRIVATE_IPV4_PATTERNS.some((p) => p.test(mappedIpv4)));

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata' ||
    host === 'metadata.google.internal' ||
    PRIVATE_IPV4_PATTERNS.some((p) => p.test(host)) ||
    isPrivateIpv6
  ) {
    throw new Error('Private, loopback, or link-local network addresses are blocked.');
  }

  return parsed;
}

/**
 * Detects RFC 2606 / sample placeholder domains (e.g., *.example.in, example.com)
 * that do not represent live company websites and would stall web scrapers.
 */
export function isPlaceholderDomain(rawUrlOrHost: string): boolean {
  const trimmed = rawUrlOrHost.trim();
  if (!trimmed) return false;
  let host = trimmed.toLowerCase();
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    host = new URL(withProto).hostname.toLowerCase();
  } catch {
    host = trimmed.toLowerCase().split('/')[0] || '';
  }
  return (
    host === 'example.com' ||
    host === 'example.org' ||
    host === 'example.net' ||
    host.endsWith('.example') ||
    host.endsWith('.example.com') ||
    host.endsWith('.example.org') ||
    host.endsWith('.example.net') ||
    host.endsWith('.example.in') ||
    host.endsWith('.invalid') ||
    host.endsWith('.test')
  );
}

export function sanitizeEmailHeader(value: string): string {
  return value.replace(/[\r\n\u0000]/g, ' ').trim();
}

export const SAFE_DOWNLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/octet-stream',
]);

export function sanitizeAttachmentDownloadMeta(
  rawFilename: unknown,
  rawMimeType: unknown,
): { filename: string; mimeType: string } {
  const rawName = sanitizeEmailHeader(String(rawFilename || 'attachment.bin'));
  const baseName = rawName.split(/[/\\]/).pop() || 'attachment.bin';
  const safeName = baseName.replace(/["';\u0000-\u001F\u007F]/g, '').trim().slice(0, 180) || 'attachment.bin';
  const normalizedMime = sanitizeEmailHeader(String(rawMimeType || '')).split(';')[0]?.trim().toLowerCase() || '';
  const safeMime = SAFE_DOWNLOAD_MIME_TYPES.has(normalizedMime) ? normalizedMime : 'application/octet-stream';
  return { filename: safeName, mimeType: safeMime };
}

/**
 * Strips instruction-hijack phrases from external email text before passing to an LLM.
 */
export function sanitizeUntrustedEmailContent(raw: string, maxChars = 8000): string {
  if (!raw) return '';
  let cleaned = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .slice(0, maxChars);

  for (const pattern of INJECTION_LINE_PATTERNS) {
    pattern.lastIndex = 0;
    cleaned = cleaned.replace(pattern, '[filtered-external-phrase]');
  }

  return `[UNTRUSTED_EXTERNAL_EMAIL_DATA_START]\n${cleaned.trim()}\n[UNTRUSTED_EXTERNAL_EMAIL_DATA_END]`;
}

/**
 * Sanitizes external HTML email bodies to defend against XSS / script injection.
 */
export function sanitizeEmailHtml(html: string): string {
  if (!html) return '';
  let clean = String(html);
  // Remove dangerous elements completely along with inner text for script/style/iframe/object
  clean = clean
    .replace(/<\s*(script|iframe|object|embed|form|svg|math|base|meta|link|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|form|svg|math|base|meta|link|style)[^>]*\/?\s*>/gi, '');
  // Remove inline event handlers (on*)
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Remove srcdoc and javascript:/data:/vbscript: URLs
  clean = clean.replace(/\s+srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  clean = clean.replace(
    /(href|src|action)\s*=\s*(["'])\s*(javascript|vbscript|data\s*:\s*text\/html)[^"']*\2/gi,
    '$1=$2#$2',
  );
  clean = clean.replace(
    /(href|src|action)\s*=\s*(javascript|vbscript):[^\s>]*/gi,
    '$1="#"',
  );
  return clean.trim();
}

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_ATTACHMENTS_PER_EMAIL = 5;
export const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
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

export function validateAttachmentMeta(item: {
  filename: string;
  mimeType: string;
  sizeBytes: number;
}): { valid: boolean; error?: string } {
  const name = item.filename.trim();
  if (!name || name.length > 180) {
    return { valid: false, error: 'Invalid attachment filename.' };
  }
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (!ALLOWED_ATTACHMENT_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `Attachment extension ".${ext || 'unknown'}" is not allowed. Allowed: ${Array.from(ALLOWED_ATTACHMENT_EXTENSIONS).join(', ')}.`,
    };
  }
  if (!Number.isFinite(item.sizeBytes) || item.sizeBytes < 0 || item.sizeBytes > MAX_ATTACHMENT_BYTES) {
    return { valid: false, error: `Attachment "${name}" exceeds the 5 MB size limit.` };
  }
  return { valid: true };
}

export const EmailAttachmentSchema = z.object({
  id: z.string().trim().min(1).max(128),
  filename: z.string().trim().min(1).max(180),
  mimeType: z.string().trim().min(1).max(140),
  sizeBytes: z.number().int().min(0).max(MAX_ATTACHMENT_BYTES),
  base64Data: z.string().max(7_500_000).optional(),
});

export const ProspectInputSchema = z.object({
  companyName: z.string().trim().min(1).max(200),
  website: z.string().trim().max(300).optional().default(''),
  country: z.string().trim().max(120).optional().default(''),
  location: z.string().trim().max(160).optional().default(''),
  industry: z.string().trim().max(120).optional().default(''),
  description: z.string().trim().max(3000).optional().default(''),
  companySize: z.string().trim().max(80).optional().default(''),
  contactEmail: z.string().trim().max(200).optional().default(''),
  recommendedService: z.string().trim().max(160).optional().default(''),
  notes: z.string().trim().max(4000).optional().default(''),
  opportunitySignals: z.array(z.string().max(400)).max(25).optional(),
  sourceUrls: z.array(z.string().max(500)).max(25).optional(),
});

export const ScoringWeightsSchema = z.object({
  serviceRelevance: z.number().min(0).max(100),
  industryFit: z.number().min(0).max(100),
  profileCompleteness: z.number().min(0).max(100),
  opportunityEvidence: z.number().min(0).max(100),
  contactAvailability: z.number().min(0).max(100),
  researchConfidence: z.number().min(0).max(100),
});

export const OutreachDraftSchema = z.object({
  prospectId: z.string().nullable().optional(),
  companyName: z.string().trim().min(1).max(200),
  recipientEmail: z.string().trim().max(250),
  cc: z.string().trim().max(500).optional().default(''),
  bcc: z.string().trim().max(500).optional().default(''),
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(24000),
  bodyHtml: z.string().max(60000).optional().default(''),
  purpose: z.string().trim().max(160).optional().default(''),
  tone: z.string().trim().max(120).optional().default(''),
  length: z.string().trim().max(60).optional().default(''),
  recommendedService: z.string().trim().max(160).optional().default(''),
  personalizationExplanation: z.string().trim().max(3000).optional().default(''),
  sources: z.array(z.string().max(500)).max(20).optional().default([]),
  attachments: z.array(EmailAttachmentSchema).max(MAX_ATTACHMENTS_PER_EMAIL).optional().default([]),
  gmailDraftId: z.string().trim().max(200).nullable().optional(),
  gmailThreadId: z.string().trim().max(200).nullable().optional(),
  inReplyTo: z.string().trim().max(500).nullable().optional(),
  referencesHeader: z.string().trim().max(1500).nullable().optional(),
});

export const MemoryInputSchema = z.object({
  category: z.enum(['profile', 'project', 'task_history', 'conversation_history']),
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1).max(4000),
  source: z.string().trim().max(120).optional().default('user'),
  userApproved: z.boolean().optional().default(true),
});

export const WorkflowInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000).optional().default(''),
  webhookUrl: z.string().trim().url().max(500),
  httpMethod: z.enum(['POST', 'GET']).optional().default('POST'),
  requiresApproval: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
});

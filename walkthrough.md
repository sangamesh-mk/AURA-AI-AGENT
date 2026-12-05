# Security Summary

As part of preparing AURA for public launch, the backend, client-side sync, database rules, and HTTP serving configuration were reviewed and hardened against common web and AI-agent vulnerabilities:

1. **Sandbox & Google Account Isolation (`src/server/auth/authMiddleware.ts`, `src/server/api/routes.ts`)**:
   - `POST /api/auth/sandbox` now locks sandbox sessions strictly to the fixed `'sandbox-preview'` (`'sandbox@aura.local'`) workspace identity and ignores any caller-supplied `userId` or `email` fields in the request body.
   - `createAuthMiddleware` verifies whether an authenticated sandbox token targets an existing user record whose `authMode` is `'google'` and rejects it with HTTP `401`, preventing sandbox credentials from accessing Google-authenticated workspaces.

2. **SSRF & Attachment Download Hardening (`src/server/domain/security.ts`, `src/server/api/routes.ts`)**:
   - `validateSafePublicUrl` now explicitly rejects URLs containing embedded userinfo (`user:pass@`), `.localhost`, `metadata`, `metadata.google.internal`, `0.0.0.0`, CGNAT `100.64.0.0/10`, and IPv6 loopback/unspecified/ULA/link-local/IPv4-mapped (`::`, `::1`, `fc00::/7`, `fe80::/10`, `::ffff:*`) targets before live web scraping or webhook requests are sent.
   - `GET /api/outreach/gmail/messages/:messageId/attachments/:attachmentId` uses `sanitizeAttachmentDownloadMeta` to sanitize filenames (stripping directory traversal segments and control characters/quotes) and clamp unsafe MIME types (`text/html`, `image/svg+xml`, `application/javascript`) to `application/octet-stream` with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.

3. **Prompt Injection Boundaries (`src/server/api/routes.ts`)**:
   - External prospect, research, and email fields passed to Gemini in `/api/outreach/generate`, `/api/outreach/ai-assist`, and `/api/outreach/follow-ups` are sanitized through `sanitizeUntrustedWebContent` / `sanitizeUntrustedEmailContent` and separated from a strict data-only `systemInstruction`.

4. **Production Transport, Caching & Firestore Schema Enforcement (`src/server/bootstrap.ts`, `firestore.rules`, `firebase-blueprint.json`, `src/firebase/auth.ts`)**:
   - Disabled `X-Powered-By`, applied `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and HTTPS/production `Strict-Transport-Security` without adding `X-Frame-Options` (preserving iframe compatibility), and masked internal 500 error messages when `NODE_ENV=production`.
   - Enabled `experimentalAutoDetectLongPolling` + graceful local offline fallback in `src/firebase/auth.ts` and `src/firebase/firestoreSync.ts`, and deployed tightened field/type/enum/size validation in `firestore.rules` across `outreachDrafts`, `followUps`, and `communications`.

5. **Git Secret-Scanning & Firebase Config Hygiene (`.gitignore`, `firebase-applet-config.example.json`, `.env.example`, `src/firebase/auth.ts`, `src/server/auth/authMiddleware.ts`)**:
   - Added `firebase-applet-config.json` to `.gitignore` and provided `firebase-applet-config.example.json` + `VITE_FIREBASE_*` / `FIREBASE_PROJECT_ID` environment variable fallbacks so future commits do not push Firebase config files to GitHub while keeping builds working cleanly. *(External follow-up required on GitHub/GCP: untrack/prune historical `firebase-applet-config.json` commits, delete the older unused key `AIzaSyBu...`, add HTTP referrer & API restrictions on the active Firebase web key, and close Alerts #1 & #2 in GitHub Security.)*

## PoC Verification

All controls were verified with automated tests, linter checks, production startup checks, and live endpoints:

- **Automated Security & Regression Suite (`npx tsx --test tests/*.test.ts`)**: 27/27 tests passed, including dedicated regression tests verifying:
  - `POST /api/auth/sandbox` ignores spoofed `{ userId, email }` parameters and always issues tokens for `sandbox-preview`.
  - Requests presenting a signed sandbox token targeting a `google`-mode account receive HTTP `401`.
  - `validateSafePublicUrl` throws and blocks SSRF bypasses (`user:pass@`, `0.0.0.0`, `[::]`, `[::ffff:127.0.0.1]`, `[fd00::1]`, `100.64.0.1`, `metadata.google.internal`, `sub.localhost`).
  - `sanitizeAttachmentDownloadMeta` strips traversal/control characters and clamps `text/html`, `image/svg+xml`, and `application/javascript` to `application/octet-stream`.
  - `isFirestoreOfflineError` and `isFirestorePermissionError` separate transient transport offline states from security rule rejections.
- **Static & Firestore Rules Validation**: `npx eslint .` (including `@firebase/eslint-plugin-security-rules`), `npm run lint` (`tsc --noEmit`), and `DeployRules` (`firestore.rules` deployment) all completed with zero errors.
- **Production Boot & Header Verification**: Built via `npm run build` and verified `NODE_ENV=production node server.ts` serving `200 OK` on `/api/health` with `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Strict-Transport-Security`, with `X-Powered-By` omitted.

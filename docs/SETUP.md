# AURA Setup & Integration Guide

## 1. Core Environment Variables

Copy `.env.example` to `.env` (or configure secrets in your hosting environment). Never commit `.env` files.

- `GEMINI_API_KEY`: Server-side API key for `@google/genai`.
- `GEMINI_MODEL`: Defaults to `gemini-4-hydrogen`. Configurable without changing code.
- `DATABASE_URL`: Path to the SQLite database file (defaults to `./data/aura.db`). The repository abstraction in `src/server/db/database.ts` is structured for migrating to PostgreSQL when needed.
- `ENCRYPTION_KEY`: 32-byte key used to encrypt user-submitted external API keys with AES-256-GCM.
- `APP_SECRET`: Server-side HMAC secret for signing local sandbox preview tokens.

## 2. Optional External Integrations

Users can also enter and test credentials per account inside **Integrations** (stored encrypted on the server):

- **Crustdata (`CRUSTDATA_API_KEY`)**: Obtain a Bearer API key from your Crustdata developer portal. AURA uses `POST https://api.crustdata.com/company/search` and `POST https://api.crustdata.com/company/enrich` (`x-api-version: 2025-11-01`).
- **Olostep (`OLOSTEP_API_KEY`)**: Obtain an API key from Olostep. AURA uses `POST https://api.olostep.com/v1/searches` and `POST https://api.olostep.com/v1/scrapes`, preserving all source URLs.
- **n8n Workflows (`N8N_BASE_URL`, `N8N_API_KEY`)**: Register production webhook URLs under **Workflows**. AURA enforces SSRF host validation and explicit user approval gates for sensitive workflows.
- **Gmail (Google Workspace)**: Handled via client-side Google Sign-In (`firebase-applet-config.json`) requesting the minimal `https://www.googleapis.com/auth/gmail.send` scope. Access tokens remain strictly in memory and are sent only on confirmed email dispatch.
- **Bitsbee Ops & Tree**: Stubbed as honest `NOT_CONFIGURED` adapter interfaces until verified endpoint documentation and credentials are provided.

## 3. Running Locally & Testing

- Start full-stack dev server on port 3000: `npm run dev`
- Run unit & mocked integration tests: `npm test`
- Type-check: `npm run lint`
- Build production client bundle: `npm run build`

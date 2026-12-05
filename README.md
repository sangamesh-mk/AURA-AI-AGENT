# AURA — Autonomous Unified Research & Action Agent

**AI-powered B2B opportunity discovery, live web intelligence, transparent prospect scoring, workflow automation, and human-approved Gmail outreach.**

Developed by **Sangamesh MK** · Powered by **Google Gemini (`gemini-4-hydrogen`)**, **Crustdata**, **Olostep**, **Firebase / Cloud Firestore**, and **Gmail Workspace**.

---

## 🚀 Live Demo

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Launch%20AURA-orange?style=for-the-badge&logo=render)](https://aura-ai-agent-1.onrender.com)

**Explore AURA:** Experience AI-powered opportunity discovery, company research, prospect management, and intelligent Gmail outreach.

## Table of Contents

- [Overview](#overview)
- [Key Capabilities](#key-capabilities)
- [System Architecture](#system-architecture)
- [AI Agent & Tool Orchestration](#ai-agent--tool-orchestration)
- [Prospect Scoring Engine](#prospect-scoring-engine)
- [Outreach & Gmail Workspace](#outreach--gmail-workspace)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Configuration & Environment Variables](#configuration--environment-variables)
- [API Reference](#api-reference)
- [Security Architecture](#security-architecture)
- [Testing, Linting & Verification](#testing-linting--verification)
- [Production Deployment Checklist](#production-deployment-checklist)

---

## Overview

**AURA** is a full-stack autonomous research and business development workspace built with React 19, TypeScript, Tailwind CSS v4, Express, SQLite (`node:sqlite`), and Firebase Auth + Cloud Firestore.

Instead of relying on static mock lists or blind bulk emailing, AURA combines:
1. **Verified company discovery** via **Crustdata** (`company/search` & `company/enrich`),
2. **Real-time web verification and source-cited scraping** via **Olostep** (`v1/searches` & `v1/scrapes`),
3. **Explainable 6-factor scoring** tied to your configured service offerings,
4. **Multi-step AI agent planning** via **Google Gemini (`gemini-4-hydrogen`)** with strict validation and explicit approval gates, and
5. **User-approved Gmail outreach & thread management** with in-memory OAuth credentials—never fabricating emails, websites, or metrics.

---

## Key Capabilities

### 1. Workspace Overview (`Dashboard`)
- Real-time KPI summary cards: **Saved Prospects**, **High-Fit (75+)**, **Emails Sent**, and **Crustdata Credits** consumed.
- Chronological **Recent Activity** audit log across discovery, research, chat, and outreach actions.
- Live **Connected Engines** monitor showing configuration readiness across Gemini, Gmail, Crustdata, and Olostep.

### 2. Autonomous AI Chat (`AI Chat`)
- **Multi-Session Persistent Conversations**: Create, switch, and delete named chat sessions synced across SQLite and Cloud Firestore.
- **Function-Calling Agent Loop**: Gemini plans multi-step workflows using schema-validated tools registered in `src/server/agent/toolRegistry.ts`.
- **Approval Gates (`ApprovalModal`)**: Any sensitive external action (dispatching an email or triggering a sensitive workflow) transitions to `NEEDS_APPROVAL` and waits for explicit user approval, rejection, or cancellation.
- **Retry & Timeout Resilience**: Cleans prior error apologies from conversation history and preserves partial executed tool results if final synthesis encounters transient timeouts.

### 3. Opportunity Discovery (`Opportunity Discovery`)
- Query real companies via Crustdata using target industry, region/country, headcount, and keyword filters.
- Deduplicates companies by normalized root domain (`normalizeDomain`).
- Every discovered result provides instant one-click actions:
  - **View Details** — opens the slide-over `ProspectDetailDrawer` with research evidence and score breakdown.
  - **Research** — pre-fills and opens deep live web verification in `Web Research`.
  - **Outreach** — transfers verified Crustdata + Olostep context directly into the AI Email Composer (leaving recipient blank if no verified email exists—never guessing addresses).
  - **Save Prospect** — persists the normalized, scored prospect into your pipeline.

### 4. Web Research Engine (`Web Research`)
- Executes live Olostep searches and URL scrapes while blocking unsafe/private network targets (`validateSafePublicUrl`).
- Categorizes findings into strict evidence tiers:
  - **Verified Facts**
  - **Observed Signals**
  - **AI Hypotheses**
- Preserves clickable public source URLs alongside structured company briefs.

### 5. Prospect CRM Pipeline (`Prospects`)
- Search and filter saved prospects by keyword, outreach stage, or fit score.
- Full outreach status lifecycle tracking:
  `NOT_CONTACTED` → `DRAFTED` → `APPROVED` → `SENT` → `REPLY_RECEIVED` / `FOLLOW_UP_REQUIRED` / `FOLLOW_UP_SENT` / `CLOSED` / `NOT_INTERESTED` / `FAILED`.
- Slide-over detail drawer (`ProspectDetailDrawer`) showing score factor breakdowns, editable internal notes, outreach drafts, and communication history timeline.
- One-click **Export CSV** and starter sample cleanup (`Clear Sample Data`).

### 6. Outreach & Gmail Management (`Outreach`)
- **AI Email Generator & Assistant**: Generates hyper-personalized outreach emails grounded strictly in verified company facts, recommended service fit, tone, and length (`Short` / `Medium` / `Detailed`), plus **Why AURA generated this email** rationale and one-click Quick Edits (*Improve Writing*, *Shorten*, *Make Professional*, *Apply Professional Tone*, *Fix Grammar*).
- **Full Composer (`EmailComposerModal`)**: Supports `To`, `Cc`, `Bcc`, custom subject, plain-text + sanitized HTML preview, attachment uploads, draft saving, and Gmail Draft sync.
- **Dual-Path Verified Send**: Dispatches directly via the Gmail REST API (`src/services/gmailDirect.ts`) or server-side RFC 2822 MIME builder (`src/server/integrations/gmail.ts` / `src/utils/mimeBuilder.ts`) and verifies the active sender mailbox before delivery.
- **Inbox, Sent, Starred & Thread Sync**: Read Gmail threads, toggle star/read state, download attachments safely, send threaded replies (`In-Reply-To` / `References`), sync inbound replies back onto prospect timelines, and schedule/manage follow-ups.

### 7. Integrations & Workflows (`Integrations`)
- Configure and live-test **Crustdata** and **Olostep** API keys per user (encrypted at rest using AES-256-GCM).
- Connect/disconnect **Gmail Workspace** OAuth in memory (`gmail.send`, `gmail.readonly`, `gmail.compose`, `gmail.modify`).
- Register, toggle, edit, delete, and trigger **n8n** webhooks with SSRF URL validation and approval rules.
- Honest adapter reporting (`NOT_CONFIGURED`) for reserved **Bitsbee Ops** and **Tree** connectors.

### 8. Responsive Multi-Device UI & Settings (`Settings`)
- Fully responsive layout across desktop (`1440px+`), tablet (`768px`), and mobile (`390px`) with slide-out mobile drawer and fixed quick-access mobile bottom navigation (`Layout.tsx`).
- Customize profile details, offered service categories, custom 6-factor scoring weights, and persistent agent memories.
- Full user data JSON export (`/api/me/export`) and complete account deletion (`/api/me`).

---

## 📸 AURA — Application Screenshots

Explore the AURA workspace and its intelligent business development capabilities.

### 1. Workspace Dashboard
![AURA Dashboard](screenshots/dashboard-overview.jpg)

### 2. AI Chat Assistant
![AURA AI Chat](screenshots/ai-chat-assistant.jpg)

### 3. Opportunity Discovery — Crustdata
![AURA Opportunity Discovery](screenshots/opportunity-discovery.jpg)

### 4. Web Research — Olostep
![AURA Web Research](screenshots/olostep-web-research.jpg)

### 5. Prospect Database
![AURA Prospect Database](screenshots/prospect-database.jpg)

### 6. Gmail Outreach Workspace
![AURA Gmail Outreach](screenshots/gmail-outreach-workspace.jpg)

### 7. Integration Management
![AURA Integrations](screenshots/integrations-status.jpg)

### 8. Prospect Data Export
![AURA Prospect Export](screenshots/prospect-data-export.jpg)

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["React 19 + Tailwind CSS v4 SPA"]
    UI["Pages & Modals\n(Dashboard, Chat, Discovery,\nResearch, Prospects, Outreach)"]
    FBAuth["Firebase Auth\n(Google Sign-In + Gmail OAuth\nIn-Memory Token Cache)"]
    FBSync["Firestore Sync\n(experimentalAutoDetectLongPolling\n+ Offline Fallback)"]
    LocalCache["Local Non-Secret Snapshot\n(Sandbox / Offline Hydration)"]
  end

  subgraph Server["Express + TypeScript Server (server.ts -> bootstrap.ts)"]
    AuthMW["Auth Middleware\n(Firebase RSA-SHA256 JWT Check\n+ HMAC Sandbox Tokens)"]
    Routes["REST API Router (/api/*)\nRate Limit + Zod Validation"]
    Orchestrator["Agent Orchestrator\n(Planning, Memory, Approvals)"]
    Registry["Tool Registry\n(9 Validated Tools)"]
    Security["Security Layer\n(AES-256-GCM, SSRF Guard,\nHTML/Prompt Sanitization)"]
    DB["SQLite Repository (node:sqlite)\nWAL + Corruption Auto-Recovery"]
  end

  subgraph External["External Services & Cloud Persistence"]
    Gemini["Google Gemini API\n(@google/genai)"]
    Crustdata["Crustdata API"]
    Olostep["Olostep Search & Scrape API"]
    Gmail["Gmail API v1"]
    N8n["n8n Webhooks"]
    Firestore["Cloud Firestore\n(firestore.rules)"]
  end

  UI -->|Bearer ID / Sandbox Token| Routes
  UI -->|Optional X-Gmail-Access-Token| Routes
  FBAuth -->|Direct Gmail REST Option| Gmail
  FBSync <-->|Per-User Rules Scoped| Firestore
  FBSync -.->|Offline Fallback| LocalCache
  Routes --> AuthMW --> DB
  Routes --> Orchestrator --> Registry
  Orchestrator --> Gemini
  Registry --> Crustdata
  Registry --> Olostep
  Registry --> N8n
  Routes --> Gmail
  Routes --> Security
```

### Persistence Strategy
AURA uses a **dual persistence architecture** designed for fast local queries alongside cross-session cloud durability:
1. **Backend SQLite (`src/server/db/database.ts`)**: Built on Node's native `node:sqlite` (`DatabaseSync`) with WAL mode, strict foreign-key user isolation, and automatic corruption detection/quarantine/recovery (`recoverFromCorruption`).
2. **Cloud Firestore (`src/firebase/firestoreSync.ts`, `firestore.rules`, `firebase-blueprint.json`)**: Automatically hydrates and synchronizes Google-authenticated user workspaces (`/users/{userId}` and subcollections `prospects`, `chatSessions`, `messages`, `activity`, `outreachDrafts`, `followUps`, `communications`). Uses `experimentalAutoDetectLongPolling: true` for proxy compatibility and falls back cleanly to local workspace snapshots if offline.

---

## AI Agent & Tool Orchestration

The `AgentOrchestrator` (`src/server/agent/orchestrator.ts`) loads the user's profile, offered services, active memories, and recent session messages, then invokes Gemini (`gemini-4-hydrogen` by default) with all registered tool declarations:

| Tool Name | Purpose | External Credits | Requires Approval |
|---|---|:---:|:---:|
| `search_prospect_database` | Queries the user's saved SQLite prospect records by keyword, country, industry, or minimum score. | No | No |
| `discover_companies_crustdata` | Searches and enriches live companies via Crustdata and normalizes them into candidate prospects. | Yes | No |
| `research_company_olostep` | Runs live Olostep search/scrape across verified public URLs to gather facts and signals. | Yes | No |
| `score_and_rank_prospects` | Applies the user's 6-factor weighted scoring rubric across saved prospects. | No | No |
| `draft_outreach_email` | Persists a personalized outreach draft linked to a prospect and recommended service. | No | No |
| `request_send_email` | Validates recipient/content and pauses as an approval task before any email leaves Gmail. | No | **Yes** |
| `create_followup_task` | Schedules a follow-up task linked to a prospect or outreach thread. | No | No |
| `trigger_n8n_workflow` | Validates registered n8n webhook URLs (SSRF-checked) and triggers or requests approval for workflows. | No | Policy-gated |
| `save_user_memory` | Stores durable user preferences, ICP criteria, or outreach rules in workspace memory. | No | No |

---

## Prospect Scoring Engine

Prospect fit (`0–100`) is computed deterministically in `src/server/domain/scoring.ts` with a full transparent breakdown rather than an opaque black-box score:

| Factor | Default Weight | What It Evaluates |
|---|---:|---|
| **Service Relevance** | `30` | Match between observed company signals/industry and your offered services. |
| **Industry Fit** | `20` | Alignment with target verticals and B2B buying context. |
| **Profile Completeness** | `15` | Presence of verified website, domain, description, industry, location, and headcount. |
| **Opportunity Evidence** | `15` | Count and strength of extracted opportunity signals and research facts. |
| **Contact Availability** | `10` | Availability of verified decision-maker contacts or verified contact email. |
| **Research Confidence** | `10` | Number of verified public source URLs and research summary depth. |

All weights are user-configurable in **Settings** (`scoringWeights`). Confidence level (`High`, `Medium`, `Low`) reflects how much verified evidence backs the score.

---

## Outreach & Gmail Workspace

AURA enforces strict outreach integrity:
- **Zero Invented Emails**: If Crustdata or Olostep has no verified contact email for a company, the recipient field remains empty for manual verification.
- **In-Memory OAuth Tokens**: Gmail access tokens obtained via Google Sign-In (`signInWithPopup`) are kept exclusively in JS/React memory (never persisted to `localStorage`, `sessionStorage`, SQLite, or Firestore).
- **Mailbox Identity Guard**: Before dispatching via Gmail, AURA verifies the active authenticated Gmail address matches the intended sender mailbox.
- **Safe HTML & MIME**: Outgoing HTML bodies and attachments are sanitized (`sanitizeEmailHtml`, `sanitizeEmailHeader`, `buildRawMimeMessageWeb` / `buildRawMimeMessage`) to strip script injections and header CRLF attacks.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, `react-markdown`, `remark-gfm`
- **Backend**: Node.js (`>=22.14` for `node:sqlite`), Express 4, Zod 4, `dotenv`, `esbuild`
- **AI SDK**: `@google/genai` (`gemini-4-hydrogen`)
- **Cloud & Auth**: Firebase JS SDK v13 (Firebase Auth + Cloud Firestore)
- **Testing & Quality**: `node:test` via `tsx`, TypeScript (`tsc --noEmit`), ESLint 10 + `@firebase/eslint-plugin-security-rules`

---

## Project Structure

```text
.
├── server.ts                            # Server entry point (boots src/server/bootstrap.ts or dist/server.mjs)
├── index.html                           # SPA HTML shell & metadata
├── metadata.json                        # App manifest & server-side Gemini capability declaration
├── package.json                         # Scripts and dependencies
├── vite.config.ts                       # Vite + Tailwind v4 configuration
├── eslint.config.mjs                    # ESLint + Firebase security rules linter configuration
├── firebase-blueprint.json              # Canonical Firestore entity schemas & collection paths
├── firestore.rules                      # Hardened Firestore security rules (8-pillar validated)
├── firebase-applet-config.example.json  # Safe template for Firebase client configuration
├── .env.example                         # Documented environment variable placeholders
├── docs/
│   └── SETUP.md                         # Condensed environment & integration setup notes
├── walkthrough.md                       # Security audit summary & PoC verification log
├── tests/
│   └── aura.test.ts                     # 27 automated unit, security, and API integration tests
└── src/
    ├── App.tsx                          # Root stateful orchestrator, workspace hydration & routing
    ├── main.tsx                         # React entry point wrapped in ErrorBoundary
    ├── index.css                        # Tailwind CSS v4 global theme
    ├── shared/
    │   └── types.ts                     # Shared TypeScript interfaces, enums & default constants
    ├── firebase/
    │   ├── auth.ts                      # Firebase Auth, Gmail popup OAuth & Firestore init (long-polling + env fallback)
    │   ├── firestoreErrors.ts           # Pure error classification (offline transport vs permission denials)
    │   └── firestoreSync.ts             # Bidirectional per-user Firestore hydration & sync
    ├── services/
    │   ├── api.ts                       # Typed frontend API client (in-memory Bearer + Gmail headers)
    │   ├── gmailDirect.ts               # Direct browser Gmail API client with fallback support
    │   └── localCache.ts                # Non-secret local snapshot cache for sandbox/offline resilience
    ├── utils/
    │   ├── emailHtml.ts                 # Email HTML preview & formatting helpers
    │   └── mimeBuilder.ts               # Browser RFC 2822 multipart MIME builder & recipient validator
    ├── components/
    │   ├── AuthScreen.tsx               # Google Sign-In & Preview Sandbox entry screen
    │   ├── Layout.tsx                   # Responsive sidebar, mobile drawer, bottom tabs & footer
    │   ├── ApprovalModal.tsx            # Human-in-the-loop approval confirmation modal
    │   ├── ProspectDetailDrawer.tsx     # Slide-over prospect dossier, score breakdown & comms timeline
    │   ├── ErrorBoundary.tsx            # React error boundary for graceful recovery
    │   └── outreach/
    │       ├── EmailComposerModal.tsx   # Full AI-assisted email composer, HTML preview & Gmail dispatcher
    │       └── OutreachAiAssistant.tsx  # Tone/length & quick-edit AI personalization panel
    ├── pages/
    │   ├── DashboardPage.tsx            # KPIs, recent activity & connected engine status
    │   ├── ChatPage.tsx                 # Persistent multi-session AI agent workspace
    │   ├── OpportunityPage.tsx          # Crustdata company search & quick outreach/research triggers
    │   ├── ResearchPage.tsx             # Olostep live web verification & evidence dossier
    │   ├── ProspectsPage.tsx            # Saved prospect CRM, filters & CSV export
    │   ├── OutreachPage.tsx             # Complete Gmail inbox/sent/drafts/follow-ups workspace
    │   ├── IntegrationsPage.tsx         # API key configuration, Gmail status & n8n workflows
    │   └── SettingsPage.tsx             # Profile, services, scoring weights, memory & data export
    └── server/
        ├── bootstrap.ts                 # Express app setup, security headers, Vite dev/prod static serving
        ├── auth/
        │   └── authMiddleware.ts        # Firebase JWT RS256 verification + locked sandbox HMAC tokens
        ├── db/
        │   ├── database.ts              # SqliteAuraRepository (schema, queries, WAL recovery)
        │   └── seedData.ts              # Deterministic starter sample prospects & default policies
        ├── domain/
        │   ├── scoring.ts               # Domain normalization & transparent 6-factor scoring rubric
        │   ├── security.ts              # AES-256-GCM crypto, SSRF blocking, HTML/prompt sanitization
        │   └── taskMachine.ts           # Task state transitions & approval gating rules
        ├── agent/
        │   ├── orchestrator.ts          # Gemini agent loop, planning & timeout-resilient synthesis
        │   └── toolRegistry.ts          # Zod-validated tool registry & execution handlers
        ├── integrations/
        │   ├── aiProvider.ts            # @google/genai wrapper (gemini-4-hydrogen)
        │   ├── crustdata.ts             # Live Crustdata search & enrich client
        │   ├── olostep.ts               # Live Olostep search & scrape client
        │   ├── gmail.ts                 # Live Gmail API & MIME helper client
        │   ├── n8n.ts                   # Live n8n webhook trigger client
        │   └── optionalAdapters.ts      # Honest NOT_CONFIGURED adapters for Bitsbee Ops & Tree
        └── api/
            └── routes.ts                # All /api/* endpoints with rate limiting & Zod schemas
```

---

## Getting Started

### Prerequisites
- **Node.js `>= 22.14`** (required for built-in `node:sqlite`)
- **npm** (or **bun**)
- A **Google Gemini API key** (`GEMINI_API_KEY`) for AI orchestration and email generation
- Optional: **Crustdata API key**, **Olostep API key**, **Firebase Project** (for Google Sign-In + Cloud Firestore + Gmail OAuth), and **n8n** instance

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
```bash
cp .env.example .env
```
Populate `GEMINI_API_KEY` (and any optional integration keys) inside `.env`.

### 3. Configure Firebase & Gmail (Optional for Sandbox Mode, Required for Google Login)
Option A — copy the template and fill in your Firebase Web App details:
```bash
cp firebase-applet-config.example.json firebase-applet-config.json
```
*(Note: `firebase-applet-config.json` is listed in `.gitignore` so personal project configs are never accidentally committed to Git.)*

Option B — set `VITE_FIREBASE_*` and `FIREBASE_PROJECT_ID` in `.env` (see below).

If using Cloud Firestore, deploy `firestore.rules` to your Firestore database and verify that Google Sign-In is enabled in Firebase Authentication.

### 4. Start Development Server
```bash
npm run dev
```
Open `http://localhost:3000` in your browser (or `http://localhost:3000?autostart=1` to enter Sandbox mode directly).

### 5. Build & Run Production
```bash
npm run build
NODE_ENV=production npm start
```
The Express server compiles the frontend to `dist/` and bundles the backend to `dist/server.mjs`, listening on `PORT` (default `3000`).

---

## Configuration & Environment Variables

| Variable | Scope | Default | Description |
|---|---|---|---|
| `GEMINI_API_KEY` | Server | — | Required for `@google/genai` chat, research synthesis, and email generation. |
| `GEMINI_MODEL` | Server | `gemini-4-hydrogen` | Default Gemini model identifier. |
| `DATABASE_URL` | Server | `./data/aura.db` | SQLite database file path. |
| `ENCRYPTION_KEY` | Server | In-memory fallback (dev) | 32-byte hex or base64 key for AES-256-GCM encryption of per-user API keys. **Set in production.** |
| `APP_SECRET` | Server | Random per-boot fallback | HMAC-SHA256 signing secret for sandbox session tokens. **Set (`>=16` chars) in production.** |
| `PORT` | Server | `3000` | HTTP listen port. |
| `APP_URL` | Server | — | Public deployment URL. |
| `CRUSTDATA_API_KEY` | Server | — | Optional default server-wide Crustdata key (users can also configure their own encrypted key in **Integrations**). |
| `OLOSTEP_API_KEY` | Server | — | Optional default server-wide Olostep key (users can also configure their own encrypted key in **Integrations**). |
| `N8N_BASE_URL` / `N8N_API_KEY` | Server | — | Optional default n8n instance configuration. |
| `FIREBASE_PROJECT_ID` | Server | — | Fallback Firebase project ID when `firebase-applet-config.json` is omitted. |
| `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_FIRESTORE_DATABASE_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID` | Client | — | Fallback Firebase Web SDK settings when `firebase-applet-config.json` is omitted. |

---

## API Reference

All routes except `/api/health` and `/api/auth/sandbox` require `Authorization: Bearer <token>` (Firebase ID token or signed sandbox token). Gmail operations require `X-Gmail-Access-Token`.

### Health & Authentication
- `GET /api/health` — Returns service health, server model configuration, and uptime status.
- `POST /api/auth/sandbox` — Issues an isolated HMAC-signed token bound strictly to `sandbox-preview` (`sandbox@aura.local`).
- `GET /api/me` / `PATCH /api/me` — Read or update profile, services, and custom scoring weights.
- `GET /api/me/export` — Export all user-owned SQLite data as JSON.
- `DELETE /api/me` — Permanently delete all user data from SQLite.
- `POST /api/workspace/hydrate` — Rehydrates ephemeral server storage from Cloud Firestore or local cache.

### AI Chat, Discovery & Research
- `GET /api/chat/sessions`, `POST /api/chat/sessions`, `DELETE /api/chat/sessions/:id` — Manage persistent chat threads.
- `GET /api/chat`, `POST /api/chat`, `DELETE /api/chat` — Fetch messages, execute multi-step agent turns (rate-limited), or clear thread history.
- `POST /api/opportunities/discover` — Run Crustdata company discovery & scoring.
- `POST /api/research` — Run live Olostep search/scraping + Gemini evidence synthesis (with SSRF checks).

### Prospects CRM
- `GET /api/prospects`, `POST /api/prospects`, `PATCH /api/prospects/:id`, `DELETE /api/prospects/:id`
- `POST /api/prospects/clear-samples` — Remove starter sample prospects.
- `GET /api/prospects/export/csv` — Download prospects as CSV.

### Outreach & Gmail
- `GET /api/outreach`, `GET /api/outreach/overview`, `POST /api/outreach`, `PATCH /api/outreach/:id`, `DELETE /api/outreach/:id`
- `POST /api/outreach/generate` — Generate grounded, personalized outreach draft via Gemini.
- `POST /api/outreach/ai-assist` — Apply AI rewrite/tone/length adjustments to an existing draft.
- `POST /api/outreach/:id/send` — Server-side confirmed email dispatch via Gmail API.
- `POST /api/outreach/:id/record-sent` — Records a confirmed direct browser Gmail send onto draft, prospect, and communication logs.
- `GET /api/outreach/follow-ups`, `POST /api/outreach/follow-ups`, `PATCH /api/outreach/follow-ups/:id`, `DELETE /api/outreach/follow-ups/:id`
- `GET /api/outreach/communications` — Prospect communication timeline.
- `GET /api/outreach/gmail/status`, `GET /api/outreach/gmail/messages`, `GET /api/outreach/gmail/messages/:id`
- `POST /api/outreach/gmail/messages/:id/star`, `POST /api/outreach/gmail/messages/:id/read`
- `GET /api/outreach/gmail/messages/:messageId/attachments/:attachmentId` — Sanitized attachment download.
- `GET /api/outreach/gmail/threads/:threadId`, `POST /api/outreach/gmail/sync-draft`, `POST /api/outreach/gmail/reply`, `POST /api/outreach/gmail/sync-replies`

### Tasks, Workflows, Integrations & Memory
- `GET /api/tasks`, `POST /api/tasks`, `POST /api/tasks/:id/approve`, `POST /api/tasks/:id/reject`, `POST /api/tasks/:id/cancel`, `POST /api/tasks/:id/retry`
- `GET /api/workflows`, `POST /api/workflows`, `PATCH /api/workflows/:id`, `DELETE /api/workflows/:id`, `POST /api/workflows/:id/run`
- `GET /api/integrations`, `PUT /api/integrations/:provider`, `POST /api/integrations/:provider/test`, `DELETE /api/integrations/:provider`
- `GET /api/memories`, `POST /api/memories`, `PATCH /api/memories/:id`, `DELETE /api/memories/:id`

---

## Security Architecture

AURA implements defense-in-depth across client, API, AI, and database layers (see `walkthrough.md` for verified security audit details):
- **Authentication & Account Isolation**: Verifies Google Firebase ID tokens against Google's JWK public keys (RS256, audience/issuer checked); rejects sandbox tokens on any existing Google-authenticated account (`401`); enforces `userId` scoping on every SQLite query and Firestore rule.
- **Zero Client Secrets**: `GEMINI_API_KEY`, OAuth secrets, `ENCRYPTION_KEY`, and `APP_SECRET` stay strictly on the server. User-submitted integration keys are encrypted at rest with **AES-256-GCM** and redacted from logs/outputs.
- **SSRF Protection**: `validateSafePublicUrl` rejects embedded userinfo, non-HTTP(S) schemes, `.localhost`, cloud metadata endpoints (`169.254.169.254`, `metadata.google.internal`), loopback, private IPv4/CGNAT ranges, and IPv6 ULA/link-local/IPv4-mapped targets (`::`, `::1`, `fc00::/7`, `fe80::/10`, `::ffff:*`).
- **Prompt Injection & XSS Boundaries**: Untrusted web and email payloads are sanitized (`sanitizeUntrustedWebContent`, `sanitizeUntrustedEmailContent`, `sanitizeEmailHtml`) before prompt construction or preview rendering; attachment downloads strip path traversal and force `application/octet-stream` + `X-Content-Type-Options: nosniff` on active file types (`text/html`, `image/svg+xml`, JS).
- **Hardened HTTP & Firestore Rules**: `app.disable('x-powered-by')`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS, masked production 500 responses, and schema-enforced `firestore.rules` validated via `@firebase/eslint-plugin-security-rules`.

---

## Testing, Linting & Verification

Run the full verification suite after making changes:

```bash
# Run all 27 unit, integration & security regression tests
npm test

# TypeScript strict type-checking
npm run lint

# ESLint + Firestore security rules audit
npx eslint .

# Full client + server production build
npm run build
```

Test coverage in `tests/aura.test.ts` includes:
- Token signing/tampering & sandbox/Google isolation
- Cross-user SQLite data isolation (`401`/`404` checks)
- Domain deduplication & 6-factor prospect scoring
- AES-256-GCM encryption, SSRF bypass blocking, attachment clamping & prompt sanitization
- Task approval state machine & orchestrator timeout resilience
- Live/mocked Crustdata, Olostep, Gmail MIME/send/timeout, and Firestore offline vs permission error classification
- SQLite corruption quarantine & automatic recovery

---

## Production Deployment Checklist

1. **Secrets & Environment**: Set strong production values for `GEMINI_API_KEY`, `ENCRYPTION_KEY` (32 bytes), and `APP_SECRET` in your hosting environment.
2. **Firebase Security**: Ensure your Firebase web API key in Google Cloud Console has HTTP referrer restrictions (`https://your-domain/*`) and API restrictions enabled, and deploy `firestore.rules` before sharing broadly.
3. **Persistent Storage**: Mount a persistent volume for `DATABASE_URL` (SQLite) if relying on long-lived server state beyond Cloud Firestore workspace hydration.
4. **Build Verification**: Run `npm run build && NODE_ENV=production npm start` and confirm `GET /api/health` returns `200 OK`.

---

## Author

**Sangamesh MK** — Creator of AURA.

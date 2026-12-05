import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  ActivityLogEntry,
  ChatMessage,
  ChatSession,
  DashboardStats,
  DEFAULT_SCORING_WEIGHTS,
  DEFAULT_SERVICE_CATEGORIES,
  FollowUpItem,
  IntegrationProvider,
  MemoryCategory,
  MemoryEntry,
  OutreachDraft,
  OutreachStatus,
  PendingApproval,
  Prospect,
  ProspectCommunication,
  ScoringWeights,
  TaskItem,
  TaskStatus,
  TaskStep,
  UserProfile,
  WorkflowConfig,
} from '../../shared/types';
import { calculateProspectScore, normalizeDomain } from '../domain/scoring';
import { containsSecretPattern, decryptSecret, encryptSecret, redactSecrets } from '../domain/security';
import { assertTaskTransition } from '../domain/taskMachine';

export interface StoredIntegrationRecord {
  provider: IntegrationProvider;
  userId: string;
  config: Record<string, string>;
  status: 'CONNECTED' | 'READY' | 'NOT_CONFIGURED' | 'ERROR';
  lastTestedAt: string | null;
  lastError: string | null;
  creditsUsed: number;
  updatedAt: string;
}

export interface AuraRepository {
  ensureUser(input: {
    id: string;
    email: string;
    name: string;
    avatarUrl?: string;
    authMode: 'google' | 'sandbox';
  }): UserProfile;
  getUser(userId: string): UserProfile | null;
  updateUserProfile(
    userId: string,
    patch: Partial<Pick<UserProfile, 'name' | 'roleTitle' | 'businessName' | 'services' | 'scoringWeights' | 'themePreference' | 'clearedSamples'>>,
  ): UserProfile | null;
  deleteUserAccount(userId: string): void;
  exportUserData(userId: string): Record<string, unknown>;
  hydrateWorkspace(
    userId: string,
    payload: {
      profile?: Partial<Pick<UserProfile, 'name' | 'roleTitle' | 'businessName' | 'services' | 'scoringWeights' | 'clearedSamples'>>;
      prospects?: Prospect[];
      chatSessions?: ChatSession[];
      chatMessages?: ChatMessage[];
      activity?: ActivityLogEntry[];
      outreachDrafts?: OutreachDraft[];
      followUps?: FollowUpItem[];
      communications?: ProspectCommunication[];
    },
  ): void;

  listProspects(
    userId: string,
    filters?: {
      search?: string;
      industry?: string;
      country?: string;
      status?: string;
      minScore?: number;
      sortBy?: 'score' | 'discovered_at' | 'company_name';
      sortOrder?: 'asc' | 'desc';
    },
  ): Prospect[];
  getProspect(userId: string, prospectId: string): Prospect | null;
  upsertProspect(
    userId: string,
    data: Omit<Prospect, 'id' | 'userId' | 'normalizedDomain' | 'score' | 'scoreBreakdown' | 'confidenceLevel' | 'discoveredAt' | 'updatedAt'> & {
      id?: string;
    },
  ): { prospect: Prospect; deduplicated: boolean };
  updateProspect(
    userId: string,
    prospectId: string,
    patch: Partial<Pick<Prospect, 'companyName' | 'website' | 'country' | 'location' | 'industry' | 'description' | 'companySize' | 'contactEmail' | 'recommendedService' | 'notes' | 'outreachStatus' | 'research' | 'opportunitySignals' | 'contacts' | 'sourceUrls'>>,
  ): Prospect | null;
  deleteProspect(userId: string, prospectId: string): boolean;
  recalculateAllProspectScores(userId: string): number;
  clearSampleData(userId: string): number;

  listOutreachDrafts(userId: string): OutreachDraft[];
  getOutreachDraft(userId: string, draftId: string): OutreachDraft | null;
  createOutreachDraft(
    userId: string,
    input: Omit<OutreachDraft, 'id' | 'userId' | 'status' | 'sentFromEmail' | 'sentAt' | 'errorMessage' | 'createdAt' | 'updatedAt'>,
  ): OutreachDraft;
  updateOutreachDraft(
    userId: string,
    draftId: string,
    patch: Partial<
      Pick<
        OutreachDraft,
        | 'companyName'
        | 'recipientEmail'
        | 'cc'
        | 'bcc'
        | 'subject'
        | 'body'
        | 'bodyHtml'
        | 'purpose'
        | 'tone'
        | 'length'
        | 'recommendedService'
        | 'personalizationExplanation'
        | 'sources'
        | 'attachments'
        | 'gmailDraftId'
        | 'gmailMessageId'
        | 'gmailThreadId'
        | 'inReplyTo'
        | 'referencesHeader'
        | 'status'
        | 'sentFromEmail'
        | 'sentAt'
        | 'errorMessage'
      >
    >,
  ): OutreachDraft | null;
  deleteOutreachDraft(userId: string, draftId: string): boolean;

  listFollowUps(userId: string): FollowUpItem[];
  getFollowUp(userId: string, followUpId: string): FollowUpItem | null;
  createFollowUp(
    userId: string,
    input: Omit<FollowUpItem, 'id' | 'userId' | 'status' | 'createdAt' | 'updatedAt'> & { status?: FollowUpItem['status'] },
  ): FollowUpItem;
  updateFollowUp(
    userId: string,
    followUpId: string,
    patch: Partial<Pick<FollowUpItem, 'reason' | 'suggestedSubject' | 'suggestedBody' | 'dueDate' | 'status'>>,
  ): FollowUpItem | null;
  deleteFollowUp(userId: string, followUpId: string): boolean;

  listCommunications(userId: string, prospectId?: string): ProspectCommunication[];
  addCommunication(
    userId: string,
    input: Omit<ProspectCommunication, 'id' | 'userId'>,
  ): ProspectCommunication;

  listTasks(userId: string): TaskItem[];
  getTask(userId: string, taskId: string): TaskItem | null;
  createTask(
    userId: string,
    input: {
      title: string;
      description: string;
      steps: TaskStep[];
      status?: TaskStatus;
      priority?: 'LOW' | 'MEDIUM' | 'HIGH';
      pendingApproval?: PendingApproval | null;
      result?: Record<string, unknown> | null;
    },
  ): TaskItem;
  transitionTask(
    userId: string,
    taskId: string,
    nextStatus: TaskStatus,
    patch?: {
      steps?: TaskStep[];
      pendingApproval?: PendingApproval | null;
      result?: Record<string, unknown> | null;
      errorDetails?: string | null;
    },
  ): TaskItem | null;

  listMemories(userId: string, category?: MemoryCategory): MemoryEntry[];
  createMemory(
    userId: string,
    input: { category: MemoryCategory; title: string; content: string; source: string; userApproved: boolean },
  ): MemoryEntry;
  updateMemory(
    userId: string,
    memoryId: string,
    patch: Partial<Pick<MemoryEntry, 'title' | 'content' | 'category' | 'userApproved'>>,
  ): MemoryEntry | null;
  deleteMemory(userId: string, memoryId: string): boolean;

  listChatSessions(userId: string): ChatSession[];
  getChatSession(userId: string, sessionId: string): ChatSession | null;
  upsertChatSession(
    userId: string,
    input: { id?: string; title?: string; preview?: string; messageCount?: number; createdAt?: string; updatedAt?: string },
  ): ChatSession;
  deleteChatSession(userId: string, sessionId: string): boolean;
  listChatMessages(userId: string, sessionId?: string): ChatMessage[];
  appendChatMessage(
    userId: string,
    msg: Omit<ChatMessage, 'id' | 'userId' | 'createdAt'>,
  ): ChatMessage;
  clearChatHistory(userId: string, sessionId?: string): void;

  getIntegration(userId: string, provider: IntegrationProvider): StoredIntegrationRecord | null;
  listIntegrations(userId: string): StoredIntegrationRecord[];
  saveIntegration(
    userId: string,
    provider: IntegrationProvider,
    config: Record<string, string>,
    status: StoredIntegrationRecord['status'],
    lastError?: string | null,
  ): StoredIntegrationRecord;
  incrementIntegrationCredits(userId: string, provider: IntegrationProvider, amount: number): void;
  clearIntegration(userId: string, provider: IntegrationProvider): void;

  listWorkflows(userId: string): WorkflowConfig[];
  getWorkflow(userId: string, workflowId: string): WorkflowConfig | null;
  createWorkflow(
    userId: string,
    input: Omit<WorkflowConfig, 'id' | 'userId' | 'lastExecutedAt' | 'lastStatus' | 'lastOutput' | 'createdAt' | 'updatedAt'>,
  ): WorkflowConfig;
  updateWorkflow(
    userId: string,
    workflowId: string,
    patch: Partial<Omit<WorkflowConfig, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): WorkflowConfig | null;
  deleteWorkflow(userId: string, workflowId: string): boolean;

  logActivity(userId: string, action: string, category: string, summary: string, details?: Record<string, unknown>): void;
  listActivity(userId: string, limit?: number): ActivityLogEntry[];
  getDashboardStats(userId: string): DashboardStats;
  recoverFromCorruption?(): boolean;
  close?(): void;
}

function isSqliteCorruptionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /malformed|corrupt|not a database|disk image/i.test(msg);
}

export class SqliteAuraRepository implements AuraRepository {
  private db: DatabaseSync;
  private readonly dbPath: string;

  constructor(dbPath = process.env.DATABASE_URL || './data/aura.db') {
    this.dbPath = dbPath;
    this.db = this.openHealthyDatabase(dbPath);
    try {
      this.migrate();
    } catch (err) {
      if (dbPath !== ':memory:' && isSqliteCorruptionError(err)) {
        console.error('Detected damaged SQLite database during migration, rebuilding cleanly:', err);
        this.safeCloseDb();
        this.quarantineDatabaseFiles(path.resolve(dbPath));
        this.db = this.createFreshFileDatabase(path.resolve(dbPath));
        this.migrate();
      } else {
        throw err;
      }
    }
  }

  private safeCloseDb(): void {
    try {
      this.db?.close();
    } catch {
      // Ignore close failure on damaged handle
    }
  }

  private quarantineDatabaseFiles(resolvedPath: string): void {
    const stamp = Date.now();
    const sidecars = ['', '-wal', '-shm', '-journal'];
    for (const suffix of sidecars) {
      const target = `${resolvedPath}${suffix}`;
      if (!fs.existsSync(target)) continue;
      try {
        if (suffix === '') {
          fs.renameSync(target, `${resolvedPath}.corrupt.${stamp}`);
        } else {
          fs.unlinkSync(target);
        }
      } catch {
        try {
          fs.unlinkSync(target);
        } catch {
          // Best-effort cleanup
        }
      }
    }
  }

  private createFreshFileDatabase(resolvedPath: string): DatabaseSync {
    const db = new DatabaseSync(resolvedPath);
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
    return db;
  }

  private openHealthyDatabase(dbPath: string): DatabaseSync {
    if (dbPath === ':memory:') {
      const mem = new DatabaseSync(':memory:');
      mem.exec('PRAGMA foreign_keys = ON;');
      return mem;
    }

    const resolved = path.resolve(dbPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });

    let candidate: DatabaseSync | null = null;
    try {
      candidate = new DatabaseSync(resolved);
      candidate.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
      try {
        candidate.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // Ignore if not currently in WAL mode
      }
      candidate.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;');
      const checkRows = candidate.prepare('PRAGMA integrity_check(1);').all() as Array<Record<string, unknown>>;
      const checkResult = String(Object.values(checkRows[0] || {})[0] || '').toLowerCase();
      if (checkResult !== 'ok') {
        throw new Error(`SQLite integrity check failed: ${checkResult || 'unknown'}`);
      }
      return candidate;
    } catch (err) {
      console.error('Detected damaged SQLite database, rebuilding cleanly:', err);
      try {
        candidate?.close();
      } catch {
        // Ignore close error
      }
      this.quarantineDatabaseFiles(resolved);
      return this.createFreshFileDatabase(resolved);
    }
  }

  recoverFromCorruption(): boolean {
    if (this.dbPath === ':memory:') return false;
    const resolved = path.resolve(this.dbPath);
    this.safeCloseDb();
    this.quarantineDatabaseFiles(resolved);
    this.db = this.createFreshFileDatabase(resolved);
    this.migrate();
    return true;
  }

  close(): void {
    this.safeCloseDb();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        name TEXT NOT NULL,
        avatar_url TEXT NOT NULL DEFAULT '',
        role_title TEXT NOT NULL DEFAULT 'Founder / Consultant',
        business_name TEXT NOT NULL DEFAULT 'Independent Studio',
        services_json TEXT NOT NULL,
        scoring_weights_json TEXT NOT NULL,
        theme_preference TEXT NOT NULL DEFAULT 'dark',
        auth_mode TEXT NOT NULL DEFAULT 'google',
        cleared_samples INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS prospects (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        company_name TEXT NOT NULL,
        website TEXT NOT NULL DEFAULT '',
        normalized_domain TEXT NOT NULL DEFAULT '',
        country TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL DEFAULT '',
        industry TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        company_size TEXT NOT NULL DEFAULT '',
        contacts_json TEXT NOT NULL DEFAULT '[]',
        contact_email TEXT NOT NULL DEFAULT '',
        research_json TEXT NOT NULL,
        opportunity_signals_json TEXT NOT NULL DEFAULT '[]',
        recommended_service TEXT NOT NULL DEFAULT '',
        score INTEGER NOT NULL DEFAULT 0,
        score_breakdown_json TEXT NOT NULL,
        confidence_level TEXT NOT NULL DEFAULT 'Low',
        source_urls_json TEXT NOT NULL DEFAULT '[]',
        outreach_status TEXT NOT NULL DEFAULT 'NOT_CONTACTED',
        notes TEXT NOT NULL DEFAULT '',
        is_sample INTEGER NOT NULL DEFAULT 0,
        discovered_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_prospects_user ON prospects(user_id);
      CREATE INDEX IF NOT EXISTS idx_prospects_domain ON prospects(user_id, normalized_domain);

      CREATE TABLE IF NOT EXISTS outreach_drafts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        prospect_id TEXT,
        company_name TEXT NOT NULL,
        recipient_email TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        recommended_service TEXT NOT NULL DEFAULT '',
        personalization_explanation TEXT NOT NULL DEFAULT '',
        sources_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'DRAFT',
        sent_from_email TEXT,
        sent_at TEXT,
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_outreach_user ON outreach_drafts(user_id);

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        steps_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'QUEUED',
        priority TEXT NOT NULL DEFAULT 'MEDIUM',
        pending_approval_json TEXT,
        result_json TEXT,
        error_details TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id);

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'user',
        user_approved INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_memories_user ON memories(user_id);

      CREATE TABLE IF NOT EXISTS chat_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        preview TEXT NOT NULL DEFAULT '',
        message_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions(user_id, updated_at);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        session_id TEXT NOT NULL DEFAULT 'default',
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tool_calls_json TEXT NOT NULL DEFAULT '[]',
        plan_json TEXT NOT NULL DEFAULT '[]',
        approval_task_id TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages(user_id);

      CREATE TABLE IF NOT EXISTS integrations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        encrypted_config_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'NOT_CONFIGURED',
        last_tested_at TEXT,
        last_error TEXT,
        credits_used INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        UNIQUE(user_id, provider),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workflows (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        provider TEXT NOT NULL DEFAULT 'n8n',
        webhook_url TEXT NOT NULL,
        http_method TEXT NOT NULL DEFAULT 'POST',
        requires_approval INTEGER NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 1,
        last_executed_at TEXT,
        last_status TEXT NOT NULL DEFAULT 'IDLE',
        last_output TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS activity_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        action TEXT NOT NULL,
        category TEXT NOT NULL,
        summary TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS follow_ups (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        prospect_id TEXT,
        draft_id TEXT,
        company_name TEXT NOT NULL,
        recipient_email TEXT NOT NULL DEFAULT '',
        gmail_thread_id TEXT,
        reason TEXT NOT NULL DEFAULT '',
        suggested_subject TEXT NOT NULL DEFAULT '',
        suggested_body TEXT NOT NULL DEFAULT '',
        due_date TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_followups_user ON follow_ups(user_id);

      CREATE TABLE IF NOT EXISTS prospect_communications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        prospect_id TEXT NOT NULL,
        direction TEXT NOT NULL DEFAULT 'OUTBOUND',
        subject TEXT NOT NULL DEFAULT '',
        snippet TEXT NOT NULL DEFAULT '',
        from_email TEXT NOT NULL DEFAULT '',
        to_email TEXT NOT NULL DEFAULT '',
        gmail_message_id TEXT,
        gmail_thread_id TEXT,
        draft_id TEXT,
        status TEXT NOT NULL DEFAULT '',
        occurred_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_comms_user ON prospect_communications(user_id, prospect_id, occurred_at);
    `);

    const alterStatements = [
      'ALTER TABLE users ADD COLUMN cleared_samples INTEGER NOT NULL DEFAULT 0;',
      "ALTER TABLE outreach_drafts ADD COLUMN cc TEXT NOT NULL DEFAULT '';",
      "ALTER TABLE outreach_drafts ADD COLUMN bcc TEXT NOT NULL DEFAULT '';",
      "ALTER TABLE outreach_drafts ADD COLUMN body_html TEXT NOT NULL DEFAULT '';",
      "ALTER TABLE outreach_drafts ADD COLUMN purpose TEXT NOT NULL DEFAULT '';",
      "ALTER TABLE outreach_drafts ADD COLUMN tone TEXT NOT NULL DEFAULT '';",
      "ALTER TABLE outreach_drafts ADD COLUMN length TEXT NOT NULL DEFAULT '';",
      "ALTER TABLE outreach_drafts ADD COLUMN attachments_json TEXT NOT NULL DEFAULT '[]';",
      'ALTER TABLE outreach_drafts ADD COLUMN gmail_draft_id TEXT;',
      'ALTER TABLE outreach_drafts ADD COLUMN gmail_message_id TEXT;',
      'ALTER TABLE outreach_drafts ADD COLUMN gmail_thread_id TEXT;',
      'ALTER TABLE outreach_drafts ADD COLUMN in_reply_to TEXT;',
      'ALTER TABLE outreach_drafts ADD COLUMN references_header TEXT;',
    ];
    for (const stmt of alterStatements) {
      try {
        this.db.exec(stmt);
      } catch {
        // Column already exists
      }
    }
  }

  private now(): string {
    return new Date().toISOString();
  }

  private rowToUser(row: Record<string, unknown>): UserProfile {
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      avatarUrl: String(row.avatar_url || ''),
      roleTitle: String(row.role_title || 'Founder / Consultant'),
      businessName: String(row.business_name || 'Independent Studio'),
      services: JSON.parse(String(row.services_json)),
      scoringWeights: JSON.parse(String(row.scoring_weights_json)),
      themePreference: (row.theme_preference === 'light' ? 'light' : 'dark'),
      authMode: (row.auth_mode === 'sandbox' ? 'sandbox' : 'google'),
      clearedSamples: Boolean(row.cleared_samples),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  ensureUser(input: {
    id: string;
    email: string;
    name: string;
    avatarUrl?: string;
    authMode: 'google' | 'sandbox';
  }): UserProfile {
    const existing = this.getUser(input.id);
    const now = this.now();
    if (existing) {
      this.db
        .prepare('UPDATE users SET email = ?, name = ?, avatar_url = ?, auth_mode = ?, updated_at = ? WHERE id = ?')
        .run(input.email, input.name, input.avatarUrl || existing.avatarUrl, input.authMode, now, input.id);
      return this.getUser(input.id)!;
    }

    const defaultServices = [...DEFAULT_SERVICE_CATEGORIES];
    this.db
      .prepare(
        `INSERT INTO users (id, email, name, avatar_url, role_title, business_name, services_json, scoring_weights_json, theme_preference, auth_mode, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.email,
        input.name,
        input.avatarUrl || '',
        'AI & Digital Solutions Partner',
        'AURA Workspace',
        JSON.stringify(defaultServices),
        JSON.stringify(DEFAULT_SCORING_WEIGHTS),
        'dark',
        input.authMode,
        now,
        now,
      );

    return this.getUser(input.id)!;
  }

  getUser(userId: string): UserProfile | null {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.rowToUser(row) : null;
  }

  updateUserProfile(
    userId: string,
    patch: Partial<Pick<UserProfile, 'name' | 'roleTitle' | 'businessName' | 'services' | 'scoringWeights' | 'themePreference' | 'clearedSamples'>>,
  ): UserProfile | null {
    const user = this.getUser(userId);
    if (!user) return null;
    const now = this.now();
    this.db
      .prepare(
        `UPDATE users
         SET name = ?, role_title = ?, business_name = ?, services_json = ?, scoring_weights_json = ?, theme_preference = ?, cleared_samples = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name ?? user.name,
        patch.roleTitle ?? user.roleTitle,
        patch.businessName ?? user.businessName,
        JSON.stringify(patch.services ?? user.services),
        JSON.stringify(patch.scoringWeights ?? user.scoringWeights),
        patch.themePreference ?? user.themePreference,
        (patch.clearedSamples ?? user.clearedSamples) ? 1 : 0,
        now,
        userId,
      );
    if (patch.services || patch.scoringWeights) {
      this.recalculateAllProspectScores(userId);
    }
    return this.getUser(userId);
  }

  deleteUserAccount(userId: string): void {
    this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  }

  exportUserData(userId: string): Record<string, unknown> {
    const profile = this.getUser(userId);
    return {
      exportedAt: this.now(),
      profile,
      prospects: this.listProspects(userId),
      chatSessions: this.listChatSessions(userId),
      outreachDrafts: this.listOutreachDrafts(userId),
      followUps: this.listFollowUps(userId),
      communications: this.listCommunications(userId),
      tasks: this.listTasks(userId),
      memories: this.listMemories(userId),
      workflows: this.listWorkflows(userId),
      activity: this.listActivity(userId, 100),
      // Intentionally omit encrypted integration secrets & auth tokens from exports.
      integrationsSummary: this.listIntegrations(userId).map((i) => ({
        provider: i.provider,
        status: i.status,
        creditsUsed: i.creditsUsed,
        lastTestedAt: i.lastTestedAt,
      })),
    };
  }

  hydrateWorkspace(
    userId: string,
    payload: {
      profile?: Partial<Pick<UserProfile, 'name' | 'roleTitle' | 'businessName' | 'services' | 'scoringWeights' | 'clearedSamples'>>;
      prospects?: Prospect[];
      chatSessions?: ChatSession[];
      chatMessages?: ChatMessage[];
      activity?: ActivityLogEntry[];
      outreachDrafts?: OutreachDraft[];
      followUps?: FollowUpItem[];
      communications?: ProspectCommunication[];
    },
  ): void {
    if (payload.profile) {
      this.updateUserProfile(userId, payload.profile);
    }

    if (payload.profile?.clearedSamples) {
      this.db.prepare('DELETE FROM prospects WHERE user_id = ? AND is_sample = 1').run(userId);
    }

    if (Array.isArray(payload.prospects)) {
      // Remove auto-seeded starter samples so hydrated snapshots never duplicate samples or resurrect deleted ones
      this.db.prepare('DELETE FROM prospects WHERE user_id = ? AND is_sample = 1').run(userId);
    }

    if (Array.isArray(payload.prospects) && payload.prospects.length > 0) {
      const insertStmt = this.db.prepare(
        `INSERT INTO prospects (
          id, user_id, company_name, website, normalized_domain, country, location, industry,
          description, company_size, contacts_json, contact_email, research_json, opportunity_signals_json,
          recommended_service, score, score_breakdown_json, confidence_level, source_urls_json,
          outreach_status, notes, is_sample, discovered_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          company_name = excluded.company_name,
          website = excluded.website,
          normalized_domain = excluded.normalized_domain,
          country = excluded.country,
          location = excluded.location,
          industry = excluded.industry,
          description = excluded.description,
          company_size = excluded.company_size,
          contacts_json = excluded.contacts_json,
          contact_email = excluded.contact_email,
          research_json = excluded.research_json,
          opportunity_signals_json = excluded.opportunity_signals_json,
          recommended_service = excluded.recommended_service,
          score = excluded.score,
          score_breakdown_json = excluded.score_breakdown_json,
          confidence_level = excluded.confidence_level,
          source_urls_json = excluded.source_urls_json,
          outreach_status = excluded.outreach_status,
          notes = excluded.notes,
          is_sample = excluded.is_sample,
          updated_at = excluded.updated_at
        WHERE prospects.user_id = excluded.user_id`,
      );

      for (const p of payload.prospects) {
        const domain = p.normalizedDomain || normalizeDomain(p.website || p.companyName);
        insertStmt.run(
          p.id,
          userId,
          p.companyName,
          p.website || '',
          domain,
          p.country || '',
          p.location || '',
          p.industry || '',
          p.description || '',
          p.companySize || '',
          JSON.stringify(p.contacts || []),
          p.contactEmail || '',
          JSON.stringify(p.research || { summary: '', verifiedFacts: [], observedSignals: [], aiHypotheses: [] }),
          JSON.stringify(p.opportunitySignals || []),
          p.recommendedService || '',
          Number(p.score || 0),
          JSON.stringify(p.scoreBreakdown || { overallScore: p.score || 0, confidenceLevel: p.confidenceLevel || 'Low', breakdown: [], supportingEvidence: [], missingInformation: [], disclaimer: '' }),
          p.confidenceLevel || 'Low',
          JSON.stringify(p.sourceUrls || []),
          p.outreachStatus || OutreachStatus.NOT_CONTACTED,
          p.notes || '',
          p.isSample ? 1 : 0,
          p.discoveredAt || this.now(),
          p.updatedAt || this.now(),
        );
      }
    }

    if (Array.isArray(payload.chatSessions)) {
      const sesStmt = this.db.prepare(
        `INSERT INTO chat_sessions (id, user_id, title, preview, message_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           preview = excluded.preview,
           message_count = excluded.message_count,
           updated_at = excluded.updated_at
         WHERE chat_sessions.user_id = excluded.user_id`,
      );
      for (const s of payload.chatSessions) {
        sesStmt.run(
          s.id,
          userId,
          s.title || 'Chat Session',
          s.preview || '',
          Number(s.messageCount || 0),
          s.createdAt || this.now(),
          s.updatedAt || this.now(),
        );
      }
    }

    if (Array.isArray(payload.chatMessages)) {
      const msgStmt = this.db.prepare(
        `INSERT INTO chat_messages (id, user_id, session_id, role, content, tool_calls_json, plan_json, approval_task_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
      );
      for (const m of payload.chatMessages) {
        msgStmt.run(
          m.id,
          userId,
          m.sessionId || 'default',
          m.role,
          m.content,
          JSON.stringify(m.toolCalls || []),
          JSON.stringify(m.plan || []),
          m.approvalTaskId || null,
          m.createdAt || this.now(),
        );
      }
    }

    if (Array.isArray(payload.activity)) {
      const actStmt = this.db.prepare(
        `INSERT INTO activity_logs (id, user_id, action, category, summary, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, '{}', ?)
         ON CONFLICT(id) DO NOTHING`,
      );
      for (const a of payload.activity) {
        actStmt.run(a.id, userId, a.action, a.category, a.summary, a.createdAt || this.now());
      }
    }

    if (Array.isArray(payload.outreachDrafts)) {
      const draftStmt = this.db.prepare(
        `INSERT INTO outreach_drafts (
          id, user_id, prospect_id, company_name, recipient_email, cc, bcc, subject, body, body_html,
          purpose, tone, length, recommended_service, personalization_explanation, sources_json,
          attachments_json, gmail_draft_id, gmail_message_id, gmail_thread_id, in_reply_to, references_header,
          status, sent_from_email, sent_at, error_message, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          company_name = excluded.company_name,
          recipient_email = excluded.recipient_email,
          cc = excluded.cc,
          bcc = excluded.bcc,
          subject = excluded.subject,
          body = excluded.body,
          body_html = excluded.body_html,
          purpose = excluded.purpose,
          tone = excluded.tone,
          length = excluded.length,
          recommended_service = excluded.recommended_service,
          personalization_explanation = excluded.personalization_explanation,
          sources_json = excluded.sources_json,
          gmail_draft_id = excluded.gmail_draft_id,
          gmail_message_id = excluded.gmail_message_id,
          gmail_thread_id = excluded.gmail_thread_id,
          in_reply_to = excluded.in_reply_to,
          references_header = excluded.references_header,
          status = excluded.status,
          sent_from_email = excluded.sent_from_email,
          sent_at = excluded.sent_at,
          error_message = excluded.error_message,
          updated_at = excluded.updated_at
        WHERE outreach_drafts.user_id = excluded.user_id`,
      );
      for (const d of payload.outreachDrafts) {
        draftStmt.run(
          d.id,
          userId,
          d.prospectId || null,
          d.companyName,
          d.recipientEmail || '',
          d.cc || '',
          d.bcc || '',
          d.subject || '',
          d.body || '',
          d.bodyHtml || '',
          d.purpose || '',
          d.tone || '',
          d.length || '',
          d.recommendedService || '',
          d.personalizationExplanation || '',
          JSON.stringify(d.sources || []),
          JSON.stringify(d.attachments || []),
          d.gmailDraftId || null,
          d.gmailMessageId || null,
          d.gmailThreadId || null,
          d.inReplyTo || null,
          d.referencesHeader || null,
          d.status || 'DRAFT',
          d.sentFromEmail || null,
          d.sentAt || null,
          d.errorMessage || null,
          d.createdAt || this.now(),
          d.updatedAt || this.now(),
        );
      }
    }

    if (Array.isArray(payload.followUps)) {
      const fStmt = this.db.prepare(
        `INSERT INTO follow_ups (
          id, user_id, prospect_id, draft_id, company_name, recipient_email, gmail_thread_id,
          reason, suggested_subject, suggested_body, due_date, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          reason = excluded.reason,
          suggested_subject = excluded.suggested_subject,
          suggested_body = excluded.suggested_body,
          due_date = excluded.due_date,
          status = excluded.status,
          updated_at = excluded.updated_at
        WHERE follow_ups.user_id = excluded.user_id`,
      );
      for (const f of payload.followUps) {
        fStmt.run(
          f.id,
          userId,
          f.prospectId || null,
          f.draftId || null,
          f.companyName,
          f.recipientEmail || '',
          f.gmailThreadId || null,
          f.reason || '',
          f.suggestedSubject || '',
          f.suggestedBody || '',
          f.dueDate || '',
          f.status || 'PENDING',
          f.createdAt || this.now(),
          f.updatedAt || this.now(),
        );
      }
    }

    if (Array.isArray(payload.communications)) {
      const cStmt = this.db.prepare(
        `INSERT INTO prospect_communications (
          id, user_id, prospect_id, direction, subject, snippet, from_email, to_email,
          gmail_message_id, gmail_thread_id, draft_id, status, occurred_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING`,
      );
      for (const c of payload.communications) {
        cStmt.run(
          c.id,
          userId,
          c.prospectId,
          c.direction || 'OUTBOUND',
          c.subject || '',
          c.snippet || '',
          c.fromEmail || '',
          c.toEmail || '',
          c.gmailMessageId || null,
          c.gmailThreadId || null,
          c.draftId || null,
          c.status || '',
          c.occurredAt || this.now(),
        );
      }
    }
  }

  private rowToProspect(row: Record<string, unknown>): Prospect {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      companyName: String(row.company_name),
      website: String(row.website || ''),
      normalizedDomain: String(row.normalized_domain || ''),
      country: String(row.country || ''),
      location: String(row.location || ''),
      industry: String(row.industry || ''),
      description: String(row.description || ''),
      companySize: String(row.company_size || ''),
      contacts: JSON.parse(String(row.contacts_json || '[]')),
      contactEmail: String(row.contact_email || ''),
      research: JSON.parse(String(row.research_json)),
      opportunitySignals: JSON.parse(String(row.opportunity_signals_json || '[]')),
      recommendedService: String(row.recommended_service || ''),
      score: Number(row.score || 0),
      scoreBreakdown: JSON.parse(String(row.score_breakdown_json)),
      confidenceLevel: (row.confidence_level as Prospect['confidenceLevel']) || 'Low',
      sourceUrls: JSON.parse(String(row.source_urls_json || '[]')),
      outreachStatus: (row.outreach_status as OutreachStatus) || OutreachStatus.NOT_CONTACTED,
      notes: String(row.notes || ''),
      isSample: Boolean(row.is_sample),
      discoveredAt: String(row.discovered_at),
      updatedAt: String(row.updated_at),
    };
  }

  listProspects(
    userId: string,
    filters?: {
      search?: string;
      industry?: string;
      country?: string;
      status?: string;
      minScore?: number;
      sortBy?: 'score' | 'discovered_at' | 'company_name';
      sortOrder?: 'asc' | 'desc';
    },
  ): Prospect[] {
    const sortCol =
      filters?.sortBy === 'company_name'
        ? 'company_name'
        : filters?.sortBy === 'discovered_at'
          ? 'discovered_at'
          : 'score';
    const sortDir = filters?.sortOrder === 'asc' ? 'ASC' : 'DESC';

    const rows = this.db
      .prepare(`SELECT * FROM prospects WHERE user_id = ? ORDER BY ${sortCol} ${sortDir}`)
      .all(userId) as Record<string, unknown>[];

    let items = rows.map((r) => this.rowToProspect(r));

    if (filters?.search) {
      const q = filters.search.toLowerCase();
      items = items.filter(
        (p) =>
          p.companyName.toLowerCase().includes(q) ||
          p.industry.toLowerCase().includes(q) ||
          p.location.toLowerCase().includes(q) ||
          p.recommendedService.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q),
      );
    }
    if (filters?.industry && filters.industry !== 'ALL') {
      items = items.filter((p) => p.industry.toLowerCase() === filters.industry!.toLowerCase());
    }
    if (filters?.country && filters.country !== 'ALL') {
      items = items.filter((p) => p.country.toLowerCase().includes(filters.country!.toLowerCase()));
    }
    if (filters?.status && filters.status !== 'ALL') {
      items = items.filter((p) => p.outreachStatus === filters.status);
    }
    if (typeof filters?.minScore === 'number') {
      items = items.filter((p) => p.score >= filters.minScore!);
    }

    return items;
  }

  getProspect(userId: string, prospectId: string): Prospect | null {
    const row = this.db
      .prepare('SELECT * FROM prospects WHERE id = ? AND user_id = ?')
      .get(prospectId, userId) as Record<string, unknown> | undefined;
    return row ? this.rowToProspect(row) : null;
  }

  upsertProspect(
    userId: string,
    data: Omit<Prospect, 'id' | 'userId' | 'normalizedDomain' | 'score' | 'scoreBreakdown' | 'confidenceLevel' | 'discoveredAt' | 'updatedAt'> & {
      id?: string;
    },
  ): { prospect: Prospect; deduplicated: boolean } {
    const user = this.getUser(userId);
    const services = user?.services ?? [...DEFAULT_SERVICE_CATEGORIES];
    const weights = user?.scoringWeights ?? DEFAULT_SCORING_WEIGHTS;
    const domain = normalizeDomain(data.website || data.companyName);

    // Check duplicate by normalized domain or exact company name for this user
    const existingRow = domain
      ? (this.db
          .prepare('SELECT * FROM prospects WHERE user_id = ? AND normalized_domain = ?')
          .get(userId, domain) as Record<string, unknown> | undefined)
      : (this.db
          .prepare('SELECT * FROM prospects WHERE user_id = ? AND LOWER(company_name) = LOWER(?)')
          .get(userId, data.companyName) as Record<string, unknown> | undefined);

    const scoreResult = calculateProspectScore(data, services, weights);
    const now = this.now();

    if (existingRow) {
      const existing = this.rowToProspect(existingRow);
      const mergedSignals = Array.from(new Set([...existing.opportunitySignals, ...data.opportunitySignals]));
      const mergedUrls = Array.from(new Set([...existing.sourceUrls, ...data.sourceUrls]));
      const mergedResearch = {
        verifiedFacts: Array.from(new Set([...existing.research.verifiedFacts, ...data.research.verifiedFacts])),
        observedSignals: Array.from(new Set([...existing.research.observedSignals, ...data.research.observedSignals])),
        aiHypotheses: Array.from(new Set([...existing.research.aiHypotheses, ...data.research.aiHypotheses])),
        summary: data.research.summary || existing.research.summary,
      };
      const mergedScore = calculateProspectScore(
        {
          ...data,
          website: data.website || existing.website,
          country: data.country || existing.country,
          location: data.location || existing.location,
          industry: data.industry || existing.industry,
          description: data.description || existing.description,
          companySize: data.companySize || existing.companySize,
          contacts: data.contacts.length > 0 ? data.contacts : existing.contacts,
          contactEmail: data.contactEmail || existing.contactEmail,
          research: mergedResearch,
          opportunitySignals: mergedSignals,
          recommendedService: data.recommendedService || existing.recommendedService,
          sourceUrls: mergedUrls,
        },
        services,
        weights,
      );

      this.db
        .prepare(
          `UPDATE prospects SET
            website = ?, country = ?, location = ?, industry = ?, description = ?, company_size = ?,
            contacts_json = ?, contact_email = ?, research_json = ?, opportunity_signals_json = ?,
            recommended_service = ?, score = ?, score_breakdown_json = ?, confidence_level = ?,
            source_urls_json = ?, notes = ?, is_sample = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`,
        )
        .run(
          data.website || existing.website,
          data.country || existing.country,
          data.location || existing.location,
          data.industry || existing.industry,
          data.description || existing.description,
          data.companySize || existing.companySize,
          JSON.stringify(data.contacts.length > 0 ? data.contacts : existing.contacts),
          data.contactEmail || existing.contactEmail,
          JSON.stringify(mergedResearch),
          JSON.stringify(mergedSignals),
          data.recommendedService || existing.recommendedService,
          mergedScore.overallScore,
          JSON.stringify(mergedScore),
          mergedScore.confidenceLevel,
          JSON.stringify(mergedUrls),
          data.notes || existing.notes,
          data.isSample ? 1 : 0,
          now,
          existing.id,
          userId,
        );
      return { prospect: this.getProspect(userId, existing.id)!, deduplicated: true };
    }

    const id = data.id || `pros_${crypto.randomUUID()}`;
    this.db
      .prepare(
        `INSERT INTO prospects (
          id, user_id, company_name, website, normalized_domain, country, location, industry,
          description, company_size, contacts_json, contact_email, research_json, opportunity_signals_json,
          recommended_service, score, score_breakdown_json, confidence_level, source_urls_json,
          outreach_status, notes, is_sample, discovered_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        userId,
        data.companyName,
        data.website,
        domain,
        data.country,
        data.location,
        data.industry,
        data.description,
        data.companySize,
        JSON.stringify(data.contacts),
        data.contactEmail,
        JSON.stringify(data.research),
        JSON.stringify(data.opportunitySignals),
        data.recommendedService,
        scoreResult.overallScore,
        JSON.stringify(scoreResult),
        scoreResult.confidenceLevel,
        JSON.stringify(data.sourceUrls),
        data.outreachStatus || OutreachStatus.NOT_CONTACTED,
        data.notes || '',
        data.isSample ? 1 : 0,
        now,
        now,
      );

    return { prospect: this.getProspect(userId, id)!, deduplicated: false };
  }

  updateProspect(
    userId: string,
    prospectId: string,
    patch: Partial<Pick<Prospect, 'companyName' | 'website' | 'country' | 'location' | 'industry' | 'description' | 'companySize' | 'contactEmail' | 'recommendedService' | 'notes' | 'outreachStatus' | 'research' | 'opportunitySignals' | 'contacts' | 'sourceUrls'>>,
  ): Prospect | null {
    const existing = this.getProspect(userId, prospectId);
    if (!existing) return null;

    const user = this.getUser(userId);
    const updated = {
      ...existing,
      ...patch,
    };
    const domain = normalizeDomain(updated.website || updated.companyName);
    const scoreResult = calculateProspectScore(
      updated,
      user?.services ?? [...DEFAULT_SERVICE_CATEGORIES],
      user?.scoringWeights ?? DEFAULT_SCORING_WEIGHTS,
    );
    const now = this.now();

    this.db
      .prepare(
        `UPDATE prospects SET
          company_name = ?, website = ?, normalized_domain = ?, country = ?, location = ?,
          industry = ?, description = ?, company_size = ?, contacts_json = ?, contact_email = ?,
          research_json = ?, opportunity_signals_json = ?, recommended_service = ?, score = ?,
          score_breakdown_json = ?, confidence_level = ?, source_urls_json = ?, outreach_status = ?,
          notes = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        updated.companyName,
        updated.website,
        domain,
        updated.country,
        updated.location,
        updated.industry,
        updated.description,
        updated.companySize,
        JSON.stringify(updated.contacts),
        updated.contactEmail,
        JSON.stringify(updated.research),
        JSON.stringify(updated.opportunitySignals),
        updated.recommendedService,
        scoreResult.overallScore,
        JSON.stringify(scoreResult),
        scoreResult.confidenceLevel,
        JSON.stringify(updated.sourceUrls),
        updated.outreachStatus,
        updated.notes,
        now,
        prospectId,
        userId,
      );

    return this.getProspect(userId, prospectId);
  }

  deleteProspect(userId: string, prospectId: string): boolean {
    const result = this.db
      .prepare('DELETE FROM prospects WHERE id = ? AND user_id = ?')
      .run(prospectId, userId);
    return result.changes > 0;
  }

  recalculateAllProspectScores(userId: string): number {
    const user = this.getUser(userId);
    if (!user) return 0;
    const prospects = this.listProspects(userId);
    const now = this.now();
    const stmt = this.db.prepare(
      'UPDATE prospects SET score = ?, score_breakdown_json = ?, confidence_level = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    );
    for (const p of prospects) {
      const scoreResult = calculateProspectScore(p, user.services, user.scoringWeights);
      stmt.run(
        scoreResult.overallScore,
        JSON.stringify(scoreResult),
        scoreResult.confidenceLevel,
        now,
        p.id,
        userId,
      );
    }
    return prospects.length;
  }

  clearSampleData(userId: string): number {
    const result = this.db
      .prepare('DELETE FROM prospects WHERE user_id = ? AND is_sample = 1')
      .run(userId);
    this.db.prepare('UPDATE users SET cleared_samples = 1, updated_at = ? WHERE id = ?').run(this.now(), userId);
    return Number(result.changes);
  }

  private rowToDraft(row: Record<string, unknown>): OutreachDraft {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      prospectId: row.prospect_id ? String(row.prospect_id) : null,
      companyName: String(row.company_name),
      recipientEmail: String(row.recipient_email),
      cc: String(row.cc || ''),
      bcc: String(row.bcc || ''),
      subject: String(row.subject),
      body: String(row.body),
      bodyHtml: String(row.body_html || ''),
      purpose: String(row.purpose || ''),
      tone: String(row.tone || ''),
      length: String(row.length || ''),
      recommendedService: String(row.recommended_service || ''),
      personalizationExplanation: String(row.personalization_explanation || ''),
      sources: JSON.parse(String(row.sources_json || '[]')),
      attachments: JSON.parse(String(row.attachments_json || '[]')),
      gmailDraftId: row.gmail_draft_id ? String(row.gmail_draft_id) : null,
      gmailMessageId: row.gmail_message_id ? String(row.gmail_message_id) : null,
      gmailThreadId: row.gmail_thread_id ? String(row.gmail_thread_id) : null,
      inReplyTo: row.in_reply_to ? String(row.in_reply_to) : null,
      referencesHeader: row.references_header ? String(row.references_header) : null,
      status: row.status as OutreachDraft['status'],
      sentFromEmail: row.sent_from_email ? String(row.sent_from_email) : null,
      sentAt: row.sent_at ? String(row.sent_at) : null,
      errorMessage: row.error_message ? String(row.error_message) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listOutreachDrafts(userId: string): OutreachDraft[] {
    const rows = this.db
      .prepare('SELECT * FROM outreach_drafts WHERE user_id = ? ORDER BY updated_at DESC')
      .all(userId) as Record<string, unknown>[];
    return rows.map((r) => this.rowToDraft(r));
  }

  getOutreachDraft(userId: string, draftId: string): OutreachDraft | null {
    const row = this.db
      .prepare('SELECT * FROM outreach_drafts WHERE id = ? AND user_id = ?')
      .get(draftId, userId) as Record<string, unknown> | undefined;
    return row ? this.rowToDraft(row) : null;
  }

  createOutreachDraft(
    userId: string,
    input: Omit<OutreachDraft, 'id' | 'userId' | 'status' | 'sentFromEmail' | 'sentAt' | 'errorMessage' | 'createdAt' | 'updatedAt'>,
  ): OutreachDraft {
    const id = `drf_${crypto.randomUUID()}`;
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO outreach_drafts (
          id, user_id, prospect_id, company_name, recipient_email, cc, bcc, subject, body, body_html,
          purpose, tone, length, recommended_service, personalization_explanation, sources_json,
          attachments_json, gmail_draft_id, gmail_message_id, gmail_thread_id, in_reply_to, references_header,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?)`,
      )
      .run(
        id,
        userId,
        input.prospectId,
        input.companyName,
        input.recipientEmail,
        input.cc || '',
        input.bcc || '',
        input.subject,
        input.body,
        input.bodyHtml || '',
        input.purpose || '',
        input.tone || '',
        input.length || '',
        input.recommendedService,
        input.personalizationExplanation,
        JSON.stringify(input.sources || []),
        JSON.stringify(input.attachments || []),
        input.gmailDraftId || null,
        input.gmailMessageId || null,
        input.gmailThreadId || null,
        input.inReplyTo || null,
        input.referencesHeader || null,
        now,
        now,
      );
    if (input.prospectId) {
      this.db
        .prepare("UPDATE prospects SET outreach_status = 'DRAFTED', updated_at = ? WHERE id = ? AND user_id = ? AND outreach_status = 'NOT_CONTACTED'")
        .run(now, input.prospectId, userId);
    }
    return this.getOutreachDraft(userId, id)!;
  }

  updateOutreachDraft(
    userId: string,
    draftId: string,
    patch: Partial<
      Pick<
        OutreachDraft,
        | 'companyName'
        | 'recipientEmail'
        | 'cc'
        | 'bcc'
        | 'subject'
        | 'body'
        | 'bodyHtml'
        | 'purpose'
        | 'tone'
        | 'length'
        | 'recommendedService'
        | 'personalizationExplanation'
        | 'sources'
        | 'attachments'
        | 'gmailDraftId'
        | 'gmailMessageId'
        | 'gmailThreadId'
        | 'inReplyTo'
        | 'referencesHeader'
        | 'status'
        | 'sentFromEmail'
        | 'sentAt'
        | 'errorMessage'
      >
    >,
  ): OutreachDraft | null {
    const existing = this.getOutreachDraft(userId, draftId);
    if (!existing) return null;
    const now = this.now();
    this.db
      .prepare(
        `UPDATE outreach_drafts SET
          company_name = ?, recipient_email = ?, cc = ?, bcc = ?, subject = ?, body = ?, body_html = ?,
          purpose = ?, tone = ?, length = ?, recommended_service = ?, personalization_explanation = ?,
          sources_json = ?, attachments_json = ?, gmail_draft_id = ?, gmail_message_id = ?,
          gmail_thread_id = ?, in_reply_to = ?, references_header = ?,
          status = ?, sent_from_email = ?, sent_at = ?, error_message = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        patch.companyName ?? existing.companyName,
        patch.recipientEmail ?? existing.recipientEmail,
        patch.cc !== undefined ? patch.cc : (existing.cc || ''),
        patch.bcc !== undefined ? patch.bcc : (existing.bcc || ''),
        patch.subject ?? existing.subject,
        patch.body ?? existing.body,
        patch.bodyHtml !== undefined ? patch.bodyHtml : (existing.bodyHtml || ''),
        patch.purpose !== undefined ? patch.purpose : (existing.purpose || ''),
        patch.tone !== undefined ? patch.tone : (existing.tone || ''),
        patch.length !== undefined ? patch.length : (existing.length || ''),
        patch.recommendedService ?? existing.recommendedService,
        patch.personalizationExplanation !== undefined ? patch.personalizationExplanation : existing.personalizationExplanation,
        JSON.stringify(patch.sources ?? existing.sources),
        JSON.stringify(patch.attachments ?? existing.attachments ?? []),
        patch.gmailDraftId !== undefined ? patch.gmailDraftId : (existing.gmailDraftId ?? null),
        patch.gmailMessageId !== undefined ? patch.gmailMessageId : (existing.gmailMessageId ?? null),
        patch.gmailThreadId !== undefined ? patch.gmailThreadId : (existing.gmailThreadId ?? null),
        patch.inReplyTo !== undefined ? patch.inReplyTo : (existing.inReplyTo ?? null),
        patch.referencesHeader !== undefined ? patch.referencesHeader : (existing.referencesHeader ?? null),
        patch.status ?? existing.status,
        patch.sentFromEmail !== undefined ? patch.sentFromEmail : existing.sentFromEmail,
        patch.sentAt !== undefined ? patch.sentAt : existing.sentAt,
        patch.errorMessage !== undefined ? patch.errorMessage : existing.errorMessage,
        now,
        draftId,
        userId,
      );
    if (patch.status === 'SENT' && existing.prospectId) {
      const isFollowUp = (patch.purpose ?? existing.purpose) === 'Follow-up Email';
      const nextProspectStatus = isFollowUp ? OutreachStatus.FOLLOW_UP_SENT : OutreachStatus.SENT;
      this.db
        .prepare('UPDATE prospects SET outreach_status = ?, updated_at = ? WHERE id = ? AND user_id = ?')
        .run(nextProspectStatus, now, existing.prospectId, userId);
    }
    return this.getOutreachDraft(userId, draftId);
  }

  deleteOutreachDraft(userId: string, draftId: string): boolean {
    const result = this.db
      .prepare('DELETE FROM outreach_drafts WHERE id = ? AND user_id = ?')
      .run(draftId, userId);
    return result.changes > 0;
  }

  private rowToFollowUp(row: Record<string, unknown>): FollowUpItem {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      prospectId: row.prospect_id ? String(row.prospect_id) : null,
      draftId: row.draft_id ? String(row.draft_id) : null,
      companyName: String(row.company_name),
      recipientEmail: String(row.recipient_email || ''),
      gmailThreadId: row.gmail_thread_id ? String(row.gmail_thread_id) : null,
      reason: String(row.reason || ''),
      suggestedSubject: String(row.suggested_subject || ''),
      suggestedBody: String(row.suggested_body || ''),
      dueDate: String(row.due_date || ''),
      status: (row.status as FollowUpItem['status']) || 'PENDING',
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listFollowUps(userId: string): FollowUpItem[] {
    const rows = this.db
      .prepare('SELECT * FROM follow_ups WHERE user_id = ? ORDER BY updated_at DESC')
      .all(userId) as Record<string, unknown>[];
    return rows.map((r) => this.rowToFollowUp(r));
  }

  getFollowUp(userId: string, followUpId: string): FollowUpItem | null {
    const row = this.db
      .prepare('SELECT * FROM follow_ups WHERE id = ? AND user_id = ?')
      .get(followUpId, userId) as Record<string, unknown> | undefined;
    return row ? this.rowToFollowUp(row) : null;
  }

  createFollowUp(
    userId: string,
    input: Omit<FollowUpItem, 'id' | 'userId' | 'status' | 'createdAt' | 'updatedAt'> & { status?: FollowUpItem['status'] },
  ): FollowUpItem {
    const id = `fup_${crypto.randomUUID()}`;
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO follow_ups (
          id, user_id, prospect_id, draft_id, company_name, recipient_email, gmail_thread_id,
          reason, suggested_subject, suggested_body, due_date, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        userId,
        input.prospectId,
        input.draftId,
        input.companyName,
        input.recipientEmail,
        input.gmailThreadId,
        input.reason,
        input.suggestedSubject,
        input.suggestedBody,
        input.dueDate,
        input.status || 'PENDING',
        now,
        now,
      );
    if (input.prospectId) {
      this.db
        .prepare("UPDATE prospects SET outreach_status = 'FOLLOW_UP_REQUIRED', updated_at = ? WHERE id = ? AND user_id = ?")
        .run(now, input.prospectId, userId);
    }
    return this.getFollowUp(userId, id)!;
  }

  updateFollowUp(
    userId: string,
    followUpId: string,
    patch: Partial<Pick<FollowUpItem, 'reason' | 'suggestedSubject' | 'suggestedBody' | 'dueDate' | 'status'>>,
  ): FollowUpItem | null {
    const existing = this.getFollowUp(userId, followUpId);
    if (!existing) return null;
    const now = this.now();
    this.db
      .prepare(
        `UPDATE follow_ups SET
          reason = ?, suggested_subject = ?, suggested_body = ?, due_date = ?, status = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        patch.reason ?? existing.reason,
        patch.suggestedSubject ?? existing.suggestedSubject,
        patch.suggestedBody ?? existing.suggestedBody,
        patch.dueDate ?? existing.dueDate,
        patch.status ?? existing.status,
        now,
        followUpId,
        userId,
      );
    return this.getFollowUp(userId, followUpId);
  }

  deleteFollowUp(userId: string, followUpId: string): boolean {
    const result = this.db
      .prepare('DELETE FROM follow_ups WHERE id = ? AND user_id = ?')
      .run(followUpId, userId);
    return result.changes > 0;
  }

  listCommunications(userId: string, prospectId?: string): ProspectCommunication[] {
    const rows = prospectId
      ? (this.db
          .prepare('SELECT * FROM prospect_communications WHERE user_id = ? AND prospect_id = ? ORDER BY occurred_at DESC')
          .all(userId, prospectId) as Record<string, unknown>[])
      : (this.db
          .prepare('SELECT * FROM prospect_communications WHERE user_id = ? ORDER BY occurred_at DESC LIMIT 200')
          .all(userId) as Record<string, unknown>[]);
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      prospectId: String(r.prospect_id),
      direction: (r.direction as ProspectCommunication['direction']) || 'OUTBOUND',
      subject: String(r.subject || ''),
      snippet: String(r.snippet || ''),
      fromEmail: String(r.from_email || ''),
      toEmail: String(r.to_email || ''),
      gmailMessageId: r.gmail_message_id ? String(r.gmail_message_id) : null,
      gmailThreadId: r.gmail_thread_id ? String(r.gmail_thread_id) : null,
      draftId: r.draft_id ? String(r.draft_id) : null,
      status: String(r.status || ''),
      occurredAt: String(r.occurred_at),
    }));
  }

  addCommunication(
    userId: string,
    input: Omit<ProspectCommunication, 'id' | 'userId'>,
  ): ProspectCommunication {
    const id = `com_${crypto.randomUUID()}`;
    this.db
      .prepare(
        `INSERT INTO prospect_communications (
          id, user_id, prospect_id, direction, subject, snippet, from_email, to_email,
          gmail_message_id, gmail_thread_id, draft_id, status, occurred_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        userId,
        input.prospectId,
        input.direction,
        input.subject,
        input.snippet,
        input.fromEmail,
        input.toEmail,
        input.gmailMessageId,
        input.gmailThreadId,
        input.draftId,
        input.status,
        input.occurredAt,
      );
    return { id, userId, ...input };
  }

  private rowToTask(row: Record<string, unknown>): TaskItem {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      title: String(row.title),
      description: String(row.description || ''),
      steps: JSON.parse(String(row.steps_json || '[]')),
      status: row.status as TaskStatus,
      priority: (row.priority as TaskItem['priority']) || 'MEDIUM',
      pendingApproval: row.pending_approval_json ? JSON.parse(String(row.pending_approval_json)) : null,
      result: row.result_json ? JSON.parse(String(row.result_json)) : null,
      errorDetails: row.error_details ? String(row.error_details) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listTasks(userId: string): TaskItem[] {
    const rows = this.db
      .prepare('SELECT * FROM tasks WHERE user_id = ? ORDER BY updated_at DESC')
      .all(userId) as Record<string, unknown>[];
    return rows.map((r) => this.rowToTask(r));
  }

  getTask(userId: string, taskId: string): TaskItem | null {
    const row = this.db
      .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
      .get(taskId, userId) as Record<string, unknown> | undefined;
    return row ? this.rowToTask(row) : null;
  }

  createTask(
    userId: string,
    input: {
      title: string;
      description: string;
      steps: TaskStep[];
      status?: TaskStatus;
      priority?: 'LOW' | 'MEDIUM' | 'HIGH';
      pendingApproval?: PendingApproval | null;
      result?: Record<string, unknown> | null;
    },
  ): TaskItem {
    const id = `tsk_${crypto.randomUUID()}`;
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO tasks (id, user_id, title, description, steps_json, status, priority, pending_approval_json, result_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        userId,
        input.title,
        input.description,
        JSON.stringify(input.steps),
        input.status ?? TaskStatus.QUEUED,
        input.priority ?? 'MEDIUM',
        input.pendingApproval ? JSON.stringify(input.pendingApproval) : null,
        input.result ? JSON.stringify(input.result) : null,
        now,
        now,
      );
    return this.getTask(userId, id)!;
  }

  transitionTask(
    userId: string,
    taskId: string,
    nextStatus: TaskStatus,
    patch?: {
      steps?: TaskStep[];
      pendingApproval?: PendingApproval | null;
      result?: Record<string, unknown> | null;
      errorDetails?: string | null;
    },
  ): TaskItem | null {
    const existing = this.getTask(userId, taskId);
    if (!existing) return null;
    if (existing.status !== nextStatus) {
      assertTaskTransition(existing.status, nextStatus);
    }
    const now = this.now();
    this.db
      .prepare(
        `UPDATE tasks SET
          status = ?, steps_json = ?, pending_approval_json = ?, result_json = ?, error_details = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        nextStatus,
        JSON.stringify(patch?.steps ?? existing.steps),
        patch?.pendingApproval !== undefined
          ? patch.pendingApproval
            ? JSON.stringify(patch.pendingApproval)
            : null
          : existing.pendingApproval
            ? JSON.stringify(existing.pendingApproval)
            : null,
        patch?.result !== undefined
          ? patch.result
            ? JSON.stringify(patch.result)
            : null
          : existing.result
            ? JSON.stringify(existing.result)
            : null,
        patch?.errorDetails !== undefined ? patch.errorDetails : existing.errorDetails,
        now,
        taskId,
        userId,
      );
    return this.getTask(userId, taskId);
  }

  listMemories(userId: string, category?: MemoryCategory): MemoryEntry[] {
    const rows = category
      ? (this.db
          .prepare('SELECT * FROM memories WHERE user_id = ? AND category = ? ORDER BY updated_at DESC')
          .all(userId, category) as Record<string, unknown>[])
      : (this.db
          .prepare('SELECT * FROM memories WHERE user_id = ? ORDER BY updated_at DESC')
          .all(userId) as Record<string, unknown>[]);
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      category: r.category as MemoryCategory,
      title: String(r.title),
      content: String(r.content),
      source: String(r.source),
      userApproved: Boolean(r.user_approved),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  createMemory(
    userId: string,
    input: { category: MemoryCategory; title: string; content: string; source: string; userApproved: boolean },
  ): MemoryEntry {
    if (containsSecretPattern(input.content) || containsSecretPattern(input.title)) {
      throw new Error('Credentials, API keys, tokens, and passwords cannot be stored in AI memory.');
    }
    const id = `mem_${crypto.randomUUID()}`;
    const now = this.now();
    const safeTitle = redactSecrets(input.title);
    const safeContent = redactSecrets(input.content);
    this.db
      .prepare(
        `INSERT INTO memories (id, user_id, category, title, content, source, user_approved, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, userId, input.category, safeTitle, safeContent, input.source, input.userApproved ? 1 : 0, now, now);
    return this.listMemories(userId).find((m) => m.id === id)!;
  }

  updateMemory(
    userId: string,
    memoryId: string,
    patch: Partial<Pick<MemoryEntry, 'title' | 'content' | 'category' | 'userApproved'>>,
  ): MemoryEntry | null {
    const existing = this.listMemories(userId).find((m) => m.id === memoryId);
    if (!existing) return null;
    if ((patch.content && containsSecretPattern(patch.content)) || (patch.title && containsSecretPattern(patch.title))) {
      throw new Error('Credentials, API keys, tokens, and passwords cannot be stored in AI memory.');
    }
    const now = this.now();
    this.db
      .prepare(
        'UPDATE memories SET title = ?, content = ?, category = ?, user_approved = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      )
      .run(
        patch.title ? redactSecrets(patch.title) : existing.title,
        patch.content ? redactSecrets(patch.content) : existing.content,
        patch.category ?? existing.category,
        patch.userApproved !== undefined ? (patch.userApproved ? 1 : 0) : (existing.userApproved ? 1 : 0),
        now,
        memoryId,
        userId,
      );
    return this.listMemories(userId).find((m) => m.id === memoryId) ?? null;
  }

  deleteMemory(userId: string, memoryId: string): boolean {
    const result = this.db.prepare('DELETE FROM memories WHERE id = ? AND user_id = ?').run(memoryId, userId);
    return result.changes > 0;
  }

  private rowToChatSession(row: Record<string, unknown>): ChatSession {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      title: String(row.title || 'New Chat'),
      preview: String(row.preview || ''),
      messageCount: Number(row.message_count || 0),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listChatSessions(userId: string): ChatSession[] {
    const rows = this.db
      .prepare('SELECT * FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC')
      .all(userId) as Record<string, unknown>[];
    if (rows.length === 0) {
      // Backfill legacy messages if any exist without a chat_sessions entry
      const legacyCountRow = this.db
        .prepare("SELECT COUNT(*) as c, MIN(created_at) as firstAt, MAX(created_at) as lastAt FROM chat_messages WHERE user_id = ? AND session_id = 'default'")
        .get(userId) as { c: number; firstAt: string | null; lastAt: string | null };
      if (legacyCountRow && Number(legacyCountRow.c) > 0) {
        const firstUser = this.db
          .prepare("SELECT content FROM chat_messages WHERE user_id = ? AND session_id = 'default' AND role = 'user' ORDER BY created_at ASC LIMIT 1")
          .get(userId) as { content: string } | undefined;
        const title = firstUser?.content ? firstUser.content.slice(0, 56) : 'Previous Conversation';
        this.upsertChatSession(userId, {
          id: 'default',
          title,
          preview: title,
          messageCount: Number(legacyCountRow.c),
          createdAt: legacyCountRow.firstAt || this.now(),
          updatedAt: legacyCountRow.lastAt || this.now(),
        });
        const refreshed = this.db
          .prepare('SELECT * FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC')
          .all(userId) as Record<string, unknown>[];
        return refreshed.map((r) => this.rowToChatSession(r));
      }
    }
    return rows.map((r) => this.rowToChatSession(r));
  }

  getChatSession(userId: string, sessionId: string): ChatSession | null {
    const row = this.db
      .prepare('SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?')
      .get(sessionId, userId) as Record<string, unknown> | undefined;
    return row ? this.rowToChatSession(row) : null;
  }

  upsertChatSession(
    userId: string,
    input: { id?: string; title?: string; preview?: string; messageCount?: number; createdAt?: string; updatedAt?: string },
  ): ChatSession {
    const id = input.id || `ses_${crypto.randomUUID()}`;
    const existing = this.getChatSession(userId, id);
    const now = this.now();
    if (existing) {
      this.db
        .prepare(
          'UPDATE chat_sessions SET title = ?, preview = ?, message_count = ?, updated_at = ? WHERE id = ? AND user_id = ?',
        )
        .run(
          input.title ?? existing.title,
          input.preview ?? existing.preview,
          input.messageCount ?? existing.messageCount,
          input.updatedAt ?? now,
          id,
          userId,
        );
      return this.getChatSession(userId, id)!;
    }

    this.db
      .prepare(
        `INSERT INTO chat_sessions (id, user_id, title, preview, message_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        userId,
        input.title || 'New Chat',
        input.preview || '',
        input.messageCount ?? 0,
        input.createdAt || now,
        input.updatedAt || now,
      );
    return this.getChatSession(userId, id)!;
  }

  deleteChatSession(userId: string, sessionId: string): boolean {
    this.db.prepare('DELETE FROM chat_messages WHERE user_id = ? AND session_id = ?').run(userId, sessionId);
    const res = this.db.prepare('DELETE FROM chat_sessions WHERE id = ? AND user_id = ?').run(sessionId, userId);
    return res.changes > 0;
  }

  listChatMessages(userId: string, sessionId = 'default'): ChatMessage[] {
    const rows = this.db
      .prepare('SELECT * FROM chat_messages WHERE user_id = ? AND session_id = ? ORDER BY created_at ASC')
      .all(userId, sessionId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      sessionId: String(r.session_id),
      role: r.role as 'user' | 'assistant',
      content: String(r.content),
      toolCalls: JSON.parse(String(r.tool_calls_json || '[]')),
      plan: JSON.parse(String(r.plan_json || '[]')),
      approvalTaskId: r.approval_task_id ? String(r.approval_task_id) : null,
      createdAt: String(r.created_at),
    }));
  }

  appendChatMessage(userId: string, msg: Omit<ChatMessage, 'id' | 'userId' | 'createdAt'>): ChatMessage {
    const id = `msg_${crypto.randomUUID()}`;
    const now = this.now();
    const sessionId = msg.sessionId || 'default';
    this.db
      .prepare(
        `INSERT INTO chat_messages (id, user_id, session_id, role, content, tool_calls_json, plan_json, approval_task_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        userId,
        sessionId,
        msg.role,
        msg.content,
        JSON.stringify(msg.toolCalls || []),
        JSON.stringify(msg.plan || []),
        msg.approvalTaskId || null,
        now,
      );

    const existingSession = this.getChatSession(userId, sessionId);
    const derivedTitle =
      msg.role === 'user' && (!existingSession || !existingSession.title || existingSession.title === 'New Chat')
        ? msg.content.replace(/\s+/g, ' ').trim().slice(0, 60)
        : existingSession?.title || 'New Chat';
    const preview = msg.content.replace(/\s+/g, ' ').trim().slice(0, 140);
    const countRow = this.db
      .prepare('SELECT COUNT(*) as c FROM chat_messages WHERE user_id = ? AND session_id = ?')
      .get(userId, sessionId) as { c: number };

    this.upsertChatSession(userId, {
      id: sessionId,
      title: derivedTitle || 'New Chat',
      preview,
      messageCount: Number(countRow?.c || 1),
      updatedAt: now,
    });

    return {
      id,
      userId,
      sessionId,
      role: msg.role,
      content: msg.content,
      toolCalls: msg.toolCalls || [],
      plan: msg.plan || [],
      approvalTaskId: msg.approvalTaskId || null,
      createdAt: now,
    };
  }

  clearChatHistory(userId: string, sessionId?: string): void {
    if (sessionId) {
      this.db.prepare('DELETE FROM chat_messages WHERE user_id = ? AND session_id = ?').run(userId, sessionId);
      const existing = this.getChatSession(userId, sessionId);
      if (existing) {
        this.upsertChatSession(userId, {
          id: sessionId,
          title: 'New Chat',
          preview: '',
          messageCount: 0,
          updatedAt: this.now(),
        });
      }
      return;
    }
    this.db.prepare('DELETE FROM chat_messages WHERE user_id = ?').run(userId);
    this.db.prepare('DELETE FROM chat_sessions WHERE user_id = ?').run(userId);
  }

  getIntegration(userId: string, provider: IntegrationProvider): StoredIntegrationRecord | null {
    const row = this.db
      .prepare('SELECT * FROM integrations WHERE user_id = ? AND provider = ?')
      .get(userId, provider) as Record<string, unknown> | undefined;
    if (!row) return null;
    let config: Record<string, string> = {};
    try {
      config = JSON.parse(decryptSecret(String(row.encrypted_config_json)));
    } catch {
      config = {};
    }
    return {
      provider: row.provider as IntegrationProvider,
      userId: String(row.user_id),
      config,
      status: row.status as StoredIntegrationRecord['status'],
      lastTestedAt: row.last_tested_at ? String(row.last_tested_at) : null,
      lastError: row.last_error ? String(row.last_error) : null,
      creditsUsed: Number(row.credits_used || 0),
      updatedAt: String(row.updated_at),
    };
  }

  listIntegrations(userId: string): StoredIntegrationRecord[] {
    const rows = this.db
      .prepare('SELECT provider FROM integrations WHERE user_id = ?')
      .all(userId) as Array<{ provider: IntegrationProvider }>;
    return rows
      .map((r) => this.getIntegration(userId, r.provider))
      .filter((x): x is StoredIntegrationRecord => x !== null);
  }

  saveIntegration(
    userId: string,
    provider: IntegrationProvider,
    config: Record<string, string>,
    status: StoredIntegrationRecord['status'],
    lastError: string | null = null,
  ): StoredIntegrationRecord {
    const now = this.now();
    const encrypted = encryptSecret(JSON.stringify(config));
    const existing = this.getIntegration(userId, provider);
    if (existing) {
      this.db
        .prepare(
          `UPDATE integrations SET encrypted_config_json = ?, status = ?, last_tested_at = ?, last_error = ?, updated_at = ?
           WHERE user_id = ? AND provider = ?`,
        )
        .run(encrypted, status, now, lastError, now, userId, provider);
    } else {
      this.db
        .prepare(
          `INSERT INTO integrations (id, user_id, provider, encrypted_config_json, status, last_tested_at, last_error, credits_used, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        )
        .run(`int_${crypto.randomUUID()}`, userId, provider, encrypted, status, now, lastError, now);
    }
    return this.getIntegration(userId, provider)!;
  }

  incrementIntegrationCredits(userId: string, provider: IntegrationProvider, amount: number): void {
    const now = this.now();
    const existing = this.getIntegration(userId, provider);
    if (!existing) {
      this.saveIntegration(userId, provider, {}, 'CONNECTED', null);
    }
    this.db
      .prepare('UPDATE integrations SET credits_used = credits_used + ?, updated_at = ? WHERE user_id = ? AND provider = ?')
      .run(amount, now, userId, provider);
  }

  clearIntegration(userId: string, provider: IntegrationProvider): void {
    this.db.prepare('DELETE FROM integrations WHERE user_id = ? AND provider = ?').run(userId, provider);
  }

  private rowToWorkflow(row: Record<string, unknown>): WorkflowConfig {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      name: String(row.name),
      description: String(row.description || ''),
      provider: 'n8n',
      webhookUrl: String(row.webhook_url),
      httpMethod: (row.http_method === 'GET' ? 'GET' : 'POST'),
      requiresApproval: Boolean(row.requires_approval),
      isActive: Boolean(row.is_active),
      lastExecutedAt: row.last_executed_at ? String(row.last_executed_at) : null,
      lastStatus: (row.last_status as WorkflowConfig['lastStatus']) || 'IDLE',
      lastOutput: row.last_output ? String(row.last_output) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listWorkflows(userId: string): WorkflowConfig[] {
    const rows = this.db
      .prepare('SELECT * FROM workflows WHERE user_id = ? ORDER BY updated_at DESC')
      .all(userId) as Record<string, unknown>[];
    return rows.map((r) => this.rowToWorkflow(r));
  }

  getWorkflow(userId: string, workflowId: string): WorkflowConfig | null {
    const row = this.db
      .prepare('SELECT * FROM workflows WHERE id = ? AND user_id = ?')
      .get(workflowId, userId) as Record<string, unknown> | undefined;
    return row ? this.rowToWorkflow(row) : null;
  }

  createWorkflow(
    userId: string,
    input: Omit<WorkflowConfig, 'id' | 'userId' | 'lastExecutedAt' | 'lastStatus' | 'lastOutput' | 'createdAt' | 'updatedAt'>,
  ): WorkflowConfig {
    const id = `wf_${crypto.randomUUID()}`;
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO workflows (id, user_id, name, description, provider, webhook_url, http_method, requires_approval, is_active, last_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'n8n', ?, ?, ?, ?, 'IDLE', ?, ?)`,
      )
      .run(
        id,
        userId,
        input.name,
        input.description,
        input.webhookUrl,
        input.httpMethod,
        input.requiresApproval ? 1 : 0,
        input.isActive ? 1 : 0,
        now,
        now,
      );
    return this.getWorkflow(userId, id)!;
  }

  updateWorkflow(
    userId: string,
    workflowId: string,
    patch: Partial<Omit<WorkflowConfig, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): WorkflowConfig | null {
    const existing = this.getWorkflow(userId, workflowId);
    if (!existing) return null;
    const now = this.now();
    this.db
      .prepare(
        `UPDATE workflows SET
          name = ?, description = ?, webhook_url = ?, http_method = ?, requires_approval = ?,
          is_active = ?, last_executed_at = ?, last_status = ?, last_output = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        patch.name ?? existing.name,
        patch.description ?? existing.description,
        patch.webhookUrl ?? existing.webhookUrl,
        patch.httpMethod ?? existing.httpMethod,
        patch.requiresApproval !== undefined ? (patch.requiresApproval ? 1 : 0) : (existing.requiresApproval ? 1 : 0),
        patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : (existing.isActive ? 1 : 0),
        patch.lastExecutedAt !== undefined ? patch.lastExecutedAt : existing.lastExecutedAt,
        patch.lastStatus ?? existing.lastStatus,
        patch.lastOutput !== undefined ? patch.lastOutput : existing.lastOutput,
        now,
        workflowId,
        userId,
      );
    return this.getWorkflow(userId, workflowId);
  }

  deleteWorkflow(userId: string, workflowId: string): boolean {
    const result = this.db.prepare('DELETE FROM workflows WHERE id = ? AND user_id = ?').run(workflowId, userId);
    return result.changes > 0;
  }

  logActivity(
    userId: string,
    action: string,
    category: string,
    summary: string,
    details: Record<string, unknown> = {},
  ): void {
    this.db
      .prepare(
        'INSERT INTO activity_logs (id, user_id, action, category, summary, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(`act_${crypto.randomUUID()}`, userId, action, category, summary, JSON.stringify(details), this.now());
  }

  listActivity(userId: string, limit = 25): ActivityLogEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM activity_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(userId, limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      action: String(r.action),
      category: String(r.category),
      summary: String(r.summary),
      createdAt: String(r.created_at),
    }));
  }

  getDashboardStats(userId: string): DashboardStats {
    const totalProspects = Number(
      (this.db.prepare('SELECT COUNT(*) as c FROM prospects WHERE user_id = ?').get(userId) as { c: number }).c,
    );
    const highFitProspects = Number(
      (this.db.prepare('SELECT COUNT(*) as c FROM prospects WHERE user_id = ? AND score >= 75').get(userId) as { c: number }).c,
    );
    const emailsDrafted = Number(
      (this.db.prepare("SELECT COUNT(*) as c FROM outreach_drafts WHERE user_id = ? AND status = 'DRAFT'").get(userId) as { c: number }).c,
    );
    const emailsSent = Number(
      (this.db.prepare("SELECT COUNT(*) as c FROM outreach_drafts WHERE user_id = ? AND status = 'SENT'").get(userId) as { c: number }).c,
    );
    const tasksCompleted = Number(
      (this.db.prepare("SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status = 'COMPLETED'").get(userId) as { c: number }).c,
    );
    const tasksNeedingApproval = Number(
      (this.db.prepare("SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status = 'NEEDS_APPROVAL'").get(userId) as { c: number }).c,
    );
    return {
      totalProspects,
      highFitProspects,
      emailsDrafted,
      emailsSent,
      tasksCompleted,
      tasksNeedingApproval,
    };
  }
}

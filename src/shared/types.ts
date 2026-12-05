export enum TaskStatus {
  QUEUED = 'QUEUED',
  RUNNING = 'RUNNING',
  NEEDS_APPROVAL = 'NEEDS_APPROVAL',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
}

export enum OutreachStatus {
  NOT_CONTACTED = 'NOT_CONTACTED',
  DRAFTED = 'DRAFTED',
  APPROVED = 'APPROVED',
  SENT = 'SENT',
  REPLY_RECEIVED = 'REPLY_RECEIVED',
  FOLLOW_UP_REQUIRED = 'FOLLOW_UP_REQUIRED',
  FOLLOW_UP_SENT = 'FOLLOW_UP_SENT',
  CLOSED = 'CLOSED',
  NOT_INTERESTED = 'NOT_INTERESTED',
  FAILED = 'FAILED',
}

export const OUTREACH_STATUS_LABELS: Record<OutreachStatus, string> = {
  [OutreachStatus.NOT_CONTACTED]: 'Not Contacted',
  [OutreachStatus.DRAFTED]: 'Draft Created',
  [OutreachStatus.APPROVED]: 'Approved',
  [OutreachStatus.SENT]: 'Email Sent',
  [OutreachStatus.REPLY_RECEIVED]: 'Reply Received',
  [OutreachStatus.FOLLOW_UP_REQUIRED]: 'Follow-up Required',
  [OutreachStatus.FOLLOW_UP_SENT]: 'Follow-up Sent',
  [OutreachStatus.CLOSED]: 'Closed',
  [OutreachStatus.NOT_INTERESTED]: 'Not Interested',
  [OutreachStatus.FAILED]: 'Failed',
};

export const EMAIL_PURPOSES = [
  'Website Development Proposal',
  'Mobile Application Development',
  'AI Integration Proposal',
  'Business Automation Proposal',
  'Software Development Services',
  'UI/UX Design Proposal',
  'Partnership Proposal',
  'General Business Introduction',
  'Follow-up Email',
  'Custom Purpose',
] as const;

export type EmailPurpose = (typeof EMAIL_PURPOSES)[number];

export const EMAIL_TONES = [
  'Professional',
  'Friendly',
  'Formal',
  'Persuasive',
  'Concise',
  'Consultative',
] as const;

export type EmailTone = (typeof EMAIL_TONES)[number];

export const EMAIL_LENGTHS = ['Short', 'Medium', 'Detailed'] as const;
export type EmailLength = (typeof EMAIL_LENGTHS)[number];

export interface EmailAttachmentMeta {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  base64Data?: string;
}

export interface GmailAttachmentRef {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  labelIds: string[];
  snippet: string;
  from: string;
  to: string;
  cc?: string;
  subject: string;
  date: string;
  internalDateMs: number;
  isUnread: boolean;
  isStarred: boolean;
  hasAttachments: boolean;
}

export interface GmailMessageDetail extends GmailMessageSummary {
  replyTo?: string;
  messageIdHeader?: string;
  referencesHeader?: string;
  bodyText: string;
  bodyHtml: string;
  attachments: GmailAttachmentRef[];
}

export interface GmailThreadDetail {
  id: string;
  subject: string;
  messages: GmailMessageDetail[];
}

export interface AiPersonalizationResult {
  subject: string;
  body: string;
  bodyHtml: string;
  recommendedService: string;
  callToAction: string;
  personalizationExplanation: string;
  verifiedFactsUsed: string[];
  observedSignalsUsed: string[];
  aiHypotheses: string[];
}

export interface FollowUpItem {
  id: string;
  userId: string;
  prospectId: string | null;
  draftId: string | null;
  companyName: string;
  recipientEmail: string;
  gmailThreadId: string | null;
  reason: string;
  suggestedSubject: string;
  suggestedBody: string;
  dueDate: string;
  status: 'PENDING' | 'APPROVED' | 'SENT' | 'DISMISSED';
  createdAt: string;
  updatedAt: string;
}

export interface ProspectCommunication {
  id: string;
  userId: string;
  prospectId: string;
  direction: 'OUTBOUND' | 'INBOUND' | 'NOTE';
  subject: string;
  snippet: string;
  fromEmail: string;
  toEmail: string;
  gmailMessageId: string | null;
  gmailThreadId: string | null;
  draftId: string | null;
  status: string;
  occurredAt: string;
}

export interface OutreachOverviewStats {
  gmailConnected: boolean;
  gmailEmail: string | null;
  totalDrafts: number;
  sentCount: number;
  failedCount: number;
  followUpPendingCount: number;
  repliedCount: number;
  uncontactedProspectsCount: number;
}

export type MemoryCategory =
  | 'profile'
  | 'project'
  | 'task_history'
  | 'conversation_history';

export type ConfidenceLevel = 'High' | 'Medium' | 'Low';

export const DEFAULT_SERVICE_CATEGORIES = [
  'Website development',
  'Mobile application development',
  'AI integration',
  'AI automation',
  'Business process automation',
  'UI/UX design',
  'Software development',
  'Digital transformation',
] as const;

export interface ScoringWeights {
  serviceRelevance: number;
  industryFit: number;
  profileCompleteness: number;
  opportunityEvidence: number;
  contactAvailability: number;
  researchConfidence: number;
}

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  serviceRelevance: 25,
  industryFit: 15,
  profileCompleteness: 15,
  opportunityEvidence: 25,
  contactAvailability: 10,
  researchConfidence: 10,
};

export interface ScoreFactorBreakdown {
  factor: keyof ScoringWeights;
  label: string;
  score: number;
  maxScore: number;
  weight: number;
  reason: string;
}

export interface ProspectScoreBreakdown {
  overallScore: number;
  confidenceLevel: ConfidenceLevel;
  breakdown: ScoreFactorBreakdown[];
  supportingEvidence: string[];
  missingInformation: string[];
  disclaimer: string;
}

export interface ResearchEvidence {
  verifiedFacts: string[];
  observedSignals: string[];
  aiHypotheses: string[];
  summary: string;
}

export interface ContactPerson {
  name: string;
  title: string;
  email?: string;
  emailVerified?: boolean;
  linkedinUrl?: string;
  source?: string;
}

export interface Prospect {
  id: string;
  userId: string;
  companyName: string;
  website: string;
  normalizedDomain: string;
  country: string;
  location: string;
  industry: string;
  description: string;
  companySize: string;
  contacts: ContactPerson[];
  contactEmail: string;
  research: ResearchEvidence;
  opportunitySignals: string[];
  recommendedService: string;
  score: number;
  scoreBreakdown: ProspectScoreBreakdown;
  confidenceLevel: ConfidenceLevel;
  sourceUrls: string[];
  outreachStatus: OutreachStatus;
  notes: string;
  isSample: boolean;
  discoveredAt: string;
  updatedAt: string;
}

export interface OutreachDraft {
  id: string;
  userId: string;
  prospectId: string | null;
  companyName: string;
  recipientEmail: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
  bodyHtml?: string;
  purpose?: string;
  tone?: string;
  length?: string;
  recommendedService: string;
  personalizationExplanation: string;
  sources: string[];
  attachments?: EmailAttachmentMeta[];
  gmailDraftId?: string | null;
  gmailMessageId?: string | null;
  gmailThreadId?: string | null;
  inReplyTo?: string | null;
  referencesHeader?: string | null;
  status: 'DRAFT' | 'APPROVED' | 'SENT' | 'FAILED';
  sentFromEmail: string | null;
  sentAt: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskStep {
  id: string;
  title: string;
  toolName?: string;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'NEEDS_APPROVAL' | 'SKIPPED' | 'CANCELLED';
  detail?: string;
}

export interface PendingApproval {
  actionType:
    | 'send_email'
    | 'trigger_workflow'
    | 'delete_prospect'
    | 'modify_external_record'
    | 'high_credit_operation';
  title: string;
  reason: string;
  externalService: string;
  consumesCredits: boolean;
  creditNote?: string;
  payloadSummary: Record<string, unknown>;
}

export interface TaskItem {
  id: string;
  userId: string;
  title: string;
  description: string;
  steps: TaskStep[];
  status: TaskStatus;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  pendingApproval: PendingApproval | null;
  result: Record<string, unknown> | null;
  errorDetails: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryEntry {
  id: string;
  userId: string;
  category: MemoryCategory;
  title: string;
  content: string;
  source: string;
  userApproved: boolean;
  createdAt: string;
  updatedAt: string;
}

export type IntegrationProvider =
  | 'gemini'
  | 'gmail'
  | 'crustdata'
  | 'olostep'
  | 'n8n'
  | 'bitsbee_ops'
  | 'tree';

export interface IntegrationStatusView {
  provider: IntegrationProvider;
  name: string;
  category: string;
  configured: boolean;
  status: 'CONNECTED' | 'READY' | 'NOT_CONFIGURED' | 'ERROR';
  hasUserKey: boolean;
  hasEnvKey: boolean;
  lastTestedAt: string | null;
  lastError: string | null;
  creditsUsed: number;
  creditNote: string;
  requiredFields: Array<{
    key: string;
    label: string;
    placeholder: string;
    secret: boolean;
  }>;
  documentationNote: string;
}

export interface WorkflowConfig {
  id: string;
  userId: string;
  name: string;
  description: string;
  provider: 'n8n';
  webhookUrl: string;
  httpMethod: 'POST' | 'GET';
  requiresApproval: boolean;
  isActive: boolean;
  lastExecutedAt: string | null;
  lastStatus: 'IDLE' | 'SUCCESS' | 'FAILED' | 'NEEDS_APPROVAL';
  lastOutput: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ToolExecutionRecord {
  toolName: string;
  args: Record<string, unknown>;
  status: 'EXECUTED' | 'NEEDS_APPROVAL' | 'FAILED' | 'NOT_CONFIGURED';
  summary: string;
  consumesCredits?: boolean;
}

export interface ChatMessage {
  id: string;
  userId: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  toolCalls: ToolExecutionRecord[];
  plan: string[];
  approvalTaskId: string | null;
  createdAt: string;
}

export interface ChatSession {
  id: string;
  userId: string;
  title: string;
  preview: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  avatarUrl: string;
  roleTitle: string;
  businessName: string;
  services: string[];
  scoringWeights: ScoringWeights;
  themePreference: 'dark' | 'light';
  authMode: 'google' | 'sandbox';
  clearedSamples?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityLogEntry {
  id: string;
  userId: string;
  action: string;
  category: string;
  summary: string;
  createdAt: string;
}

export interface DashboardStats {
  totalProspects: number;
  highFitProspects: number;
  emailsDrafted: number;
  emailsSent: number;
  tasksCompleted: number;
  tasksNeedingApproval: number;
}

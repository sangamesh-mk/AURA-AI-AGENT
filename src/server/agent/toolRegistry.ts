import { FunctionDeclaration, Type } from '@google/genai';
import { z } from 'zod';
import {
  OutreachStatus,
  PendingApproval,
  TaskStatus,
} from '../../shared/types';
import { AuraRepository } from '../db/database';
import { calculateProspectScore } from '../domain/scoring';
import { isPlaceholderDomain } from '../domain/security';
import { requiresExplicitApproval } from '../domain/taskMachine';
import { CrustdataClient, crustdataCompanyToProspectInput } from '../integrations/crustdata';
import { OlostepClient } from '../integrations/olostep';
import { N8nClient } from '../integrations/n8n';

export interface ToolContext {
  userId: string;
  repo: AuraRepository;
  crustdata: CrustdataClient;
  olostep: OlostepClient;
  n8n: N8nClient;
}

export interface ToolExecutionOutcome {
  status: 'EXECUTED' | 'NEEDS_APPROVAL' | 'FAILED' | 'NOT_CONFIGURED';
  summary: string;
  data: Record<string, unknown>;
  consumesCredits?: boolean;
  approvalTaskId?: string;
}

export interface RegisteredTool {
  name: string;
  declaration: FunctionDeclaration;
  schema: z.ZodTypeAny;
  consumesCredits?: boolean;
  execute(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolExecutionOutcome>;
}

function resolveUserApiKey(repo: AuraRepository, userId: string, provider: 'crustdata' | 'olostep', envVar: string): string | null {
  const stored = repo.getIntegration(userId, provider);
  if (stored?.config?.apiKey && stored.config.apiKey.trim()) {
    return stored.config.apiKey.trim();
  }
  const envVal = process.env[envVar];
  if (envVal && envVal.trim()) {
    return envVal.trim();
  }
  return null;
}

export class ToolRegistry {
  private tools = new Map<string, RegisteredTool>();

  register(tool: RegisteredTool): void {
    this.tools.set(tool.name, tool);
  }

  get(name: string): RegisteredTool | undefined {
    return this.tools.get(name);
  }

  getDeclarations(): FunctionDeclaration[] {
    return Array.from(this.tools.values()).map((t) => t.declaration);
  }

  async invoke(
    name: string,
    rawArgs: Record<string, unknown>,
    ctx: ToolContext,
  ): Promise<ToolExecutionOutcome> {
    const tool = this.tools.get(name);
    if (!tool) {
      return {
        status: 'FAILED',
        summary: `Unknown tool "${name}" rejected by tool registry.`,
        data: { error: `Unknown tool ${name}` },
      };
    }

    const parsed = tool.schema.safeParse(rawArgs ?? {});
    if (!parsed.success) {
      return {
        status: 'FAILED',
        summary: `Invalid tool arguments for ${name}: ${parsed.error.issues.map((i) => i.message).join('; ')}`,
        data: { validationErrors: parsed.error.issues },
      };
    }

    return tool.execute(parsed.data as Record<string, unknown>, ctx);
  }
}

export function createDefaultToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();

  registry.register({
    name: 'search_prospect_database',
    declaration: {
      name: 'search_prospect_database',
      description: 'Search the user\'s saved prospects database by keyword, country, industry, or minimum score.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          search: { type: Type.STRING, description: 'Keyword to match company name, industry, or description.' },
          country: { type: Type.STRING, description: 'Country filter.' },
          industry: { type: Type.STRING, description: 'Industry filter.' },
          minScore: { type: Type.NUMBER, description: 'Minimum prospect-fit score (0-100).' },
        },
      },
    },
    schema: z.object({
      search: z.string().trim().max(120).optional().transform((v) => v || undefined),
      country: z.string().trim().max(80).optional().transform((v) => v || undefined),
      industry: z.string().trim().max(80).optional().transform((v) => v || undefined),
      minScore: z.coerce.number().min(0).max(100).optional(),
    }),
    async execute(args, ctx) {
      const results = ctx.repo.listProspects(ctx.userId, {
        search: args.search as string | undefined,
        country: args.country as string | undefined,
        industry: args.industry as string | undefined,
        minScore: args.minScore as number | undefined,
        sortBy: 'score',
        sortOrder: 'desc',
      });
      return {
        status: 'EXECUTED',
        summary: `Found ${results.length} matching prospect(s) in your private database.`,
        data: {
          count: results.length,
          prospects: results.slice(0, 10).map((p) => ({
            id: p.id,
            companyName: p.companyName,
            website: p.website,
            country: p.country,
            industry: p.industry,
            score: p.score,
            confidenceLevel: p.confidenceLevel,
            recommendedService: p.recommendedService,
            contactEmail: p.contactEmail,
            outreachStatus: p.outreachStatus,
            opportunitySignals: p.opportunitySignals.slice(0, 3),
            researchSummary: p.research.summary.slice(0, 220),
            sourceUrls: p.sourceUrls.slice(0, 3),
            isSample: p.isSample,
          })),
        },
      };
    },
  });

  registry.register({
    name: 'discover_companies_crustdata',
    consumesCredits: true,
    declaration: {
      name: 'discover_companies_crustdata',
      description:
        'Discover B2B sales prospects via Crustdata Company Search API by country, industry, and keywords, and save normalized records into the user\'s Prospects database. Use ONLY when the user wants to find/discover potential clients or companies to save as prospects (NOT for general knowledge questions like well-known global software companies).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          country: { type: Type.STRING, description: 'Target country (e.g., India, United States, Germany).' },
          industry: { type: Type.STRING, description: 'Target industry.' },
          keywords: { type: Type.STRING, description: 'Search keywords for company description.' },
          recommendedService: { type: Type.STRING, description: 'Service category to evaluate against.' },
          limit: { type: Type.NUMBER, description: 'Max companies to fetch (1-15).' },
        },
      },
    },
    schema: z.object({
      country: z.string().trim().max(80).optional().transform((v) => v || undefined),
      industry: z.string().trim().max(80).optional().transform((v) => v || undefined),
      keywords: z.string().trim().max(200).optional().transform((v) => v || undefined),
      recommendedService: z.string().trim().max(120).optional().default('AI automation'),
      limit: z.coerce.number().int().min(1).max(15).optional().default(5),
    }),
    async execute(args, ctx) {
      const apiKey = resolveUserApiKey(ctx.repo, ctx.userId, 'crustdata', 'CRUSTDATA_API_KEY');
      if (!apiKey) {
        return {
          status: 'NOT_CONFIGURED',
          summary:
            'Crustdata is Not Configured. Configure your Crustdata API key in Integrations to run live company discovery.',
          data: { configured: false, provider: 'crustdata' },
        };
      }

      const limit = Number(args.limit ?? 5);
      if (requiresExplicitApproval('discover_companies_crustdata', { consumesCredits: true, estimatedCredits: limit })) {
        const approval: PendingApproval = {
          actionType: 'high_credit_operation',
          title: `Run Crustdata discovery for up to ${limit} companies`,
          reason: 'Fetching more than 10 company records consumes paid Crustdata API credits.',
          externalService: 'Crustdata',
          consumesCredits: true,
          creditNote: `Estimated ${limit} Crustdata search credits`,
          payloadSummary: args,
        };
        const task = ctx.repo.createTask(ctx.userId, {
          title: approval.title,
          description: approval.reason,
          steps: [{ id: 's1', title: 'Await user credit approval', toolName: 'discover_companies_crustdata', status: 'NEEDS_APPROVAL' }],
          status: TaskStatus.NEEDS_APPROVAL,
          priority: 'HIGH',
          pendingApproval: approval,
        });
        return {
          status: 'NEEDS_APPROVAL',
          summary: `Approval required before spending ~${limit} Crustdata credits.`,
          data: { approvalTaskId: task.id, pendingApproval: approval },
          consumesCredits: true,
          approvalTaskId: task.id,
        };
      }

      try {
        const { companies, creditsEstimated } = await ctx.crustdata.searchCompanies(apiKey, {
          country: args.country as string | undefined,
          industry: args.industry as string | undefined,
          keywords: args.keywords as string | undefined,
          limit,
        });
        ctx.repo.incrementIntegrationCredits(ctx.userId, 'crustdata', creditsEstimated);
        const saved = companies.map((c) =>
          ctx.repo.upsertProspect(
            ctx.userId,
            crustdataCompanyToProspectInput(c, String(args.recommendedService || 'AI automation')),
          ),
        );
        ctx.repo.logActivity(
          ctx.userId,
          'CRUSTDATA_DISCOVERY',
          'research',
          `Discovered ${saved.length} companies via Crustdata (${creditsEstimated} credits).`,
        );
        return {
          status: 'EXECUTED',
          consumesCredits: true,
          summary: `Retrieved ${saved.length} companies from Crustdata and saved them to your Prospects database.`,
          data: {
            creditsEstimated,
            companies: saved.map((s) => ({
              id: s.prospect.id,
              companyName: s.prospect.companyName,
              website: s.prospect.website,
              score: s.prospect.score,
              deduplicated: s.deduplicated,
            })),
          },
        };
      } catch (err) {
        return {
          status: 'FAILED',
          summary: err instanceof Error ? err.message : 'Crustdata search failed.',
          data: { error: err instanceof Error ? err.message : String(err) },
        };
      }
    },
  });

  registry.register({
    name: 'research_company_olostep',
    consumesCredits: true,
    declaration: {
      name: 'research_company_olostep',
      description: 'Research a company website or topic using Olostep web search/scraping while preserving source URLs.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING, description: 'Company name or research question.' },
          websiteUrl: { type: Type.STRING, description: 'Optional specific public company URL to scrape.' },
        },
        required: ['query'],
      },
    },
    schema: z.object({
      query: z.string().trim().min(2).max(240),
      websiteUrl: z.string().trim().max(400).optional().transform((v) => v || undefined),
    }),
    async execute(args, ctx) {
      const apiKey = resolveUserApiKey(ctx.repo, ctx.userId, 'olostep', 'OLOSTEP_API_KEY');
      if (!apiKey) {
        return {
          status: 'NOT_CONFIGURED',
          summary:
            'Olostep web research integration is Not Configured. Configure an Olostep API key in Integrations to run live web scraping.',
          data: { configured: false, provider: 'olostep' },
        };
      }

      try {
        if (args.websiteUrl && !isPlaceholderDomain(String(args.websiteUrl))) {
          const scraped = await ctx.olostep.scrapeUrl(apiKey, String(args.websiteUrl));
          ctx.repo.incrementIntegrationCredits(ctx.userId, 'olostep', 1);
          return {
            status: 'EXECUTED',
            consumesCredits: true,
            summary: `Scraped public page ${scraped.url} via Olostep.`,
            data: {
              url: scraped.url,
              title: scraped.title,
              content: scraped.markdownContent,
            },
          };
        }
        const results = await ctx.olostep.searchWeb(apiKey, String(args.query), 4);
        ctx.repo.incrementIntegrationCredits(ctx.userId, 'olostep', 1);
        return {
          status: 'EXECUTED',
          consumesCredits: true,
          summary: `Found ${results.length} web sources via Olostep.`,
          data: { results },
        };
      } catch (err) {
        return {
          status: 'FAILED',
          summary: err instanceof Error ? err.message : 'Olostep request failed.',
          data: { error: err instanceof Error ? err.message : String(err) },
        };
      }
    },
  });

  registry.register({
    name: 'score_and_rank_prospects',
    declaration: {
      name: 'score_and_rank_prospects',
      description: 'Recalculate transparent 0-100 prospect-fit scores for the user\'s saved prospects and return top-ranked prospects with breakdown.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          limit: { type: Type.NUMBER, description: 'Number of top ranked prospects to return.' },
        },
      },
    },
    schema: z.object({
      limit: z.coerce.number().int().min(1).max(20).optional().default(5),
    }),
    async execute(args, ctx) {
      const user = ctx.repo.getUser(ctx.userId);
      const count = ctx.repo.recalculateAllProspectScores(ctx.userId);
      const ranked = ctx.repo.listProspects(ctx.userId, { sortBy: 'score', sortOrder: 'desc' });
      const top = ranked.slice(0, Number(args.limit ?? 5)).map((p) => {
        const computed = calculateProspectScore(p, user?.services ?? [], user?.scoringWeights);
        return {
          id: p.id,
          companyName: p.companyName,
          score: computed.overallScore,
          confidenceLevel: computed.confidenceLevel,
          recommendedService: p.recommendedService,
          supportingEvidence: computed.supportingEvidence,
          missingInformation: computed.missingInformation,
        };
      });
      return {
        status: 'EXECUTED',
        summary: `Scored ${count} prospect(s) using your customized weights.`,
        data: { evaluatedCount: count, topProspects: top },
      };
    },
  });

  registry.register({
    name: 'draft_outreach_email',
    declaration: {
      name: 'draft_outreach_email',
      description: 'Create and save an editable personalized outreach email draft for a prospect. Never sends automatically.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          prospectId: { type: Type.STRING, description: 'Optional ID of existing prospect.' },
          companyName: { type: Type.STRING, description: 'Target company name.' },
          recipientEmail: { type: Type.STRING, description: 'Recipient email address.' },
          subject: { type: Type.STRING, description: 'Email subject line.' },
          body: { type: Type.STRING, description: 'Email body text.' },
          recommendedService: { type: Type.STRING, description: 'Service pitched.' },
          personalizationExplanation: { type: Type.STRING, description: 'Why this email was personalized using verified facts.' },
          sources: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Source URLs used.' },
        },
        required: ['companyName', 'subject', 'body'],
      },
    },
    schema: z.object({
      prospectId: z.string().nullable().optional(),
      companyName: z.string().trim().min(1).max(200),
      recipientEmail: z.string().trim().max(250).optional().default(''),
      subject: z.string().trim().min(1).max(300),
      body: z.string().trim().min(1).max(12000),
      recommendedService: z.string().trim().max(160).optional().default('AI automation'),
      personalizationExplanation: z.string().trim().max(2000).optional().default(''),
      sources: z.array(z.string().max(500)).max(15).optional().default([]),
    }),
    async execute(args, ctx) {
      const prospectId = (args.prospectId as string | undefined) || null;
      const prospect = prospectId ? ctx.repo.getProspect(ctx.userId, prospectId) : null;
      const draft = ctx.repo.createOutreachDraft(ctx.userId, {
        prospectId: prospect?.id ?? null,
        companyName: String(args.companyName),
        recipientEmail: String(args.recipientEmail || prospect?.contactEmail || ''),
        subject: String(args.subject),
        body: String(args.body),
        recommendedService: String(args.recommendedService || prospect?.recommendedService || ''),
        personalizationExplanation: String(args.personalizationExplanation || ''),
        sources: (args.sources as string[]) || prospect?.sourceUrls || [],
      });
      ctx.repo.logActivity(
        ctx.userId,
        'OUTREACH_DRAFTED',
        'outreach',
        `Created editable outreach draft for ${draft.companyName}.`,
      );
      return {
        status: 'EXECUTED',
        summary: `Saved editable outreach draft "${draft.subject}" for ${draft.companyName}. Review and approve it in Outreach before sending.`,
        data: { draftId: draft.id, draft },
      };
    },
  });

  registry.register({
    name: 'request_send_email',
    declaration: {
      name: 'request_send_email',
      description:
        'Queue an outreach draft for explicit user approval before sending via Gmail. Never sends automatically without user confirmation.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          draftId: { type: Type.STRING, description: 'ID of the saved outreach draft to request approval for.' },
        },
        required: ['draftId'],
      },
    },
    schema: z.object({
      draftId: z.string().trim().min(1),
    }),
    async execute(args, ctx) {
      const draft = ctx.repo.getOutreachDraft(ctx.userId, String(args.draftId));
      if (!draft) {
        return {
          status: 'FAILED',
          summary: 'Outreach draft not found for your account.',
          data: { error: 'Draft not found' },
        };
      }
      const approval: PendingApproval = {
        actionType: 'send_email',
        title: `Send email to ${draft.recipientEmail || '(missing recipient)'}`,
        reason: `AURA prepared outreach for ${draft.companyName} and requires your explicit approval before dispatching via Gmail.`,
        externalService: 'Gmail API',
        consumesCredits: false,
        payloadSummary: {
          draftId: draft.id,
          companyName: draft.companyName,
          recipientEmail: draft.recipientEmail,
          subject: draft.subject,
          bodyPreview: draft.body.slice(0, 280),
        },
      };
      const task = ctx.repo.createTask(ctx.userId, {
        title: `Approve & Send Email: ${draft.companyName}`,
        description: `Review recipient, subject, and body before sending through your authorized Gmail account.`,
        steps: [
          { id: 's1', title: 'Draft personalized outreach', toolName: 'draft_outreach_email', status: 'COMPLETED' },
          { id: 's2', title: 'Await explicit user send approval', toolName: 'request_send_email', status: 'NEEDS_APPROVAL' },
        ],
        status: TaskStatus.NEEDS_APPROVAL,
        priority: 'HIGH',
        pendingApproval: approval,
      });
      return {
        status: 'NEEDS_APPROVAL',
        approvalTaskId: task.id,
        summary: `Approval card created for sending email to ${draft.companyName}.`,
        data: { approvalTaskId: task.id, pendingApproval: approval },
      };
    },
  });

  registry.register({
    name: 'create_followup_task',
    declaration: {
      name: 'create_followup_task',
      description: 'Create an internal follow-up task in the user\'s task queue.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Task title.' },
          description: { type: Type.STRING, description: 'Detailed task description.' },
          priority: { type: Type.STRING, description: 'LOW, MEDIUM, or HIGH.' },
        },
        required: ['title', 'description'],
      },
    },
    schema: z.object({
      title: z.string().trim().min(1).max(200),
      description: z.string().trim().min(1).max(2000),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional().default('MEDIUM'),
    }),
    async execute(args, ctx) {
      const task = ctx.repo.createTask(ctx.userId, {
        title: String(args.title),
        description: String(args.description),
        steps: [{ id: 's1', title: String(args.title), status: 'PENDING' }],
        status: TaskStatus.QUEUED,
        priority: (args.priority as 'LOW' | 'MEDIUM' | 'HIGH') || 'MEDIUM',
      });
      ctx.repo.logActivity(ctx.userId, 'TASK_CREATED', 'tasks', `Created follow-up task: ${task.title}`);
      return {
        status: 'EXECUTED',
        summary: `Created task "${task.title}" (QUEUED).`,
        data: { taskId: task.id, task },
      };
    },
  });

  registry.register({
    name: 'trigger_n8n_workflow',
    declaration: {
      name: 'trigger_n8n_workflow',
      description: 'Queue or trigger a user-configured n8n workflow webhook. Workflows marked requiresApproval will always pause for explicit approval.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          workflowId: { type: Type.STRING, description: 'ID of the configured n8n workflow.' },
          payload: { type: Type.OBJECT, description: 'JSON payload to pass to the webhook.' },
        },
        required: ['workflowId'],
      },
    },
    schema: z.object({
      workflowId: z.string().trim().min(1),
      payload: z.record(z.string(), z.unknown()).optional().default({}),
    }),
    async execute(args, ctx) {
      const requestedId = String(args.workflowId);
      const wf =
        ctx.repo.getWorkflow(ctx.userId, requestedId) ||
        ctx.repo
          .listWorkflows(ctx.userId)
          .find((w) => w.name.toLowerCase() === requestedId.toLowerCase());
      if (!wf) {
        return {
          status: 'FAILED',
          summary: 'Configured n8n workflow not found.',
          data: { error: 'Workflow not found' },
        };
      }
      if (!wf.isActive) {
        return {
          status: 'FAILED',
          summary: `Workflow "${wf.name}" is currently paused/inactive.`,
          data: { error: 'Workflow inactive' },
        };
      }
      if (requiresExplicitApproval('trigger_n8n_workflow', { workflowRequiresApproval: wf.requiresApproval })) {
        const approval: PendingApproval = {
          actionType: 'trigger_workflow',
          title: `Trigger n8n workflow: ${wf.name}`,
          reason: wf.description || 'External automation workflow requires approval before execution.',
          externalService: 'n8n Webhook',
          consumesCredits: false,
          payloadSummary: {
            workflowId: wf.id,
            workflowName: wf.name,
            webhookUrl: wf.webhookUrl,
            payload: args.payload ?? {},
          },
        };
        const task = ctx.repo.createTask(ctx.userId, {
          title: `Approve Workflow: ${wf.name}`,
          description: approval.reason,
          steps: [{ id: 's1', title: `Await approval for ${wf.name}`, toolName: 'trigger_n8n_workflow', status: 'NEEDS_APPROVAL' }],
          status: TaskStatus.NEEDS_APPROVAL,
          priority: 'HIGH',
          pendingApproval: approval,
        });
        return {
          status: 'NEEDS_APPROVAL',
          approvalTaskId: task.id,
          summary: `Approval required before triggering n8n workflow "${wf.name}".`,
          data: { approvalTaskId: task.id, pendingApproval: approval },
        };
      }

      const res = await ctx.n8n.triggerWebhook({
        webhookUrl: wf.webhookUrl,
        method: wf.httpMethod,
        payload: (args.payload as Record<string, unknown>) || {},
      });
      ctx.repo.updateWorkflow(ctx.userId, wf.id, {
        lastExecutedAt: new Date().toISOString(),
        lastStatus: res.ok ? 'SUCCESS' : 'FAILED',
        lastOutput: res.output,
      });
      return {
        status: res.ok ? 'EXECUTED' : 'FAILED',
        summary: res.ok
          ? `Triggered n8n workflow "${wf.name}" (HTTP ${res.status}).`
          : `n8n workflow "${wf.name}" returned HTTP ${res.status}.`,
        data: { httpStatus: res.status, output: res.output },
      };
    },
  });

  registry.register({
    name: 'save_user_memory',
    declaration: {
      name: 'save_user_memory',
      description: 'Save a non-secret user preference or project fact to AURA persistent memory.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING, description: 'One of: profile, project, task_history' },
          title: { type: Type.STRING, description: 'Short memory title.' },
          content: { type: Type.STRING, description: 'Fact or preference to remember (never secrets/passwords).' },
        },
        required: ['category', 'title', 'content'],
      },
    },
    schema: z.object({
      category: z.enum(['profile', 'project', 'task_history']),
      title: z.string().trim().min(1).max(160),
      content: z.string().trim().min(1).max(2000),
    }),
    async execute(args, ctx) {
      try {
        const mem = ctx.repo.createMemory(ctx.userId, {
          category: args.category as 'profile' | 'project' | 'task_history',
          title: String(args.title),
          content: String(args.content),
          source: 'aura_agent',
          userApproved: true,
        });
        return {
          status: 'EXECUTED',
          summary: `Saved memory "${mem.title}" under ${mem.category}.`,
          data: { memoryId: mem.id },
        };
      } catch (err) {
        return {
          status: 'FAILED',
          summary: err instanceof Error ? err.message : 'Unable to save memory.',
          data: { error: err instanceof Error ? err.message : String(err) },
        };
      }
    },
  });

  return registry;
}

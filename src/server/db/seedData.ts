import { OutreachStatus, TaskStatus } from '../../shared/types';
import { AuraRepository } from './database';

export function seedStarterDataForNewUser(repo: AuraRepository, userId: string): void {
  const user = repo.getUser(userId);
  // Only seed if user has not cleared samples and has zero prospects and zero tasks
  if (user?.clearedSamples || repo.listProspects(userId).length > 0 || repo.listTasks(userId).length > 0) {
    return;
  }

  const p1 = repo.upsertProspect(userId, {
    companyName: 'Kaveri FinOps Systems',
    website: 'https://kaverifinops.example.in',
    country: 'India',
    location: 'Bengaluru, Karnataka',
    industry: 'FinTech',
    description:
      'B2B treasury and GST reconciliation software serving mid-market Indian manufacturers with manual onboarding workflows.',
    companySize: '45-120 employees',
    contacts: [
      {
        name: 'Ananya Deshmukh',
        title: 'VP of Product & Operations',
        email: 'ananya.deshmukh@kaverifinops.example.in',
        emailVerified: true,
        source: 'Sample starter dataset',
      },
    ],
    contactEmail: 'ananya.deshmukh@kaverifinops.example.in',
    research: {
      summary:
        'Growing B2B accounting SaaS in Bengaluru with active hiring in customer onboarding and legacy marketing web pages.',
      verifiedFacts: [
        'Headquartered in Bengaluru, India serving B2B manufacturing finance teams.',
        'Product focuses on automated GST invoice matching and vendor payouts.',
      ],
      observedSignals: [
        'Careers listing mentions scaling manual client onboarding ops.',
        'Public web portal uses dated static marketing templates without interactive ROI calculator.',
      ],
      aiHypotheses: [
        'Could reduce onboarding turnaround time via AI document extraction and self-serve workflow automation.',
      ],
    },
    opportunitySignals: [
      'Manual invoice onboarding bottlenecks noted in public product notes',
      'Legacy marketing website with slow mobile experience',
    ],
    recommendedService: 'AI automation',
    sourceUrls: ['https://kaverifinops.example.in', 'https://kaverifinops.example.in/careers'],
    outreachStatus: OutreachStatus.DRAFTED,
    notes: 'Sample prospect record. Replace or enrich with live Crustdata & Olostep data once API keys are connected.',
    isSample: true,
  }).prospect;

  repo.upsertProspect(userId, {
    companyName: 'Nordic Timber & Logistics AB',
    website: 'https://nordictimber.example.se',
    country: 'Sweden',
    location: 'Gothenburg',
    industry: 'Supply Chain & Logistics',
    description:
      'Regional timber freight coordinator managing carrier dispatches via spreadsheets and email threads.',
    companySize: '20-50 employees',
    contacts: [
      {
        name: 'Henrik Lindqvist',
        title: 'Head of Dispatch',
        email: 'henrik@nordictimber.example.se',
        emailVerified: true,
        source: 'Sample starter dataset',
      },
    ],
    contactEmail: 'henrik@nordictimber.example.se',
    research: {
      summary:
        'Mid-sized Nordic freight operator reliant on manual dispatch coordination with clear fit for process automation.',
      verifiedFacts: [
        'Operates regional freight routes out of Gothenburg, Sweden.',
        'Publishes weekly dispatch schedules via downloadable PDFs.',
      ],
      observedSignals: [
        'No customer shipment portal detected on primary web domain.',
        'High volume of repetitive quote-request forms routed via plain email.',
      ],
      aiHypotheses: [
        'Custom client portal + n8n quote routing could save 15+ ops hours weekly.',
      ],
    },
    opportunitySignals: [
      'Static PDF dispatch workflow on public website',
      'Manual email-based freight quoting process',
    ],
    recommendedService: 'Business process automation',
    sourceUrls: ['https://nordictimber.example.se', 'https://nordictimber.example.se/dispatch'],
    outreachStatus: OutreachStatus.NOT_CONTACTED,
    notes: 'Sample prospect for demonstrating multi-country filtering and scoring.',
    isSample: true,
  });

  repo.upsertProspect(userId, {
    companyName: 'Veda Craft Roasters',
    website: 'https://vedacraft.example.in',
    country: 'India',
    location: 'Mumbai, Maharashtra',
    industry: 'Consumer & D2C',
    description:
      'Specialty coffee roaster expanding wholesale cafe subscriptions across Mumbai, Pune, and Delhi.',
    companySize: '15-35 employees',
    contacts: [
      {
        name: 'Rohan Kulkarni',
        title: 'Co-Founder',
        email: 'rohan@vedacraft.example.in',
        emailVerified: false,
        source: 'Sample starter dataset',
      },
    ],
    contactEmail: 'rohan@vedacraft.example.in',
    research: {
      summary:
        'Fast-growing D2C coffee brand expanding B2B wholesale accounts with an outdated storefront.',
      verifiedFacts: [
        'Supplies specialty beans to cafes across Mumbai and Pune.',
        'Recently launched wholesale subscription tier.',
      ],
      observedSignals: [
        'Wholesale buyers currently submit orders through a single static contact page.',
        'Mobile layout exhibits cramped product cards and unoptimized checkout flow.',
      ],
      aiHypotheses: [
        'Redesigned B2B wholesale ordering portal and UI/UX refresh could lift repeat orders.',
      ],
    },
    opportunitySignals: [
      'Wholesale ordering relies on generic contact form',
      'Dated storefront UI/UX on mobile viewports',
    ],
    recommendedService: 'Website development',
    sourceUrls: ['https://vedacraft.example.in'],
    outreachStatus: OutreachStatus.NOT_CONTACTED,
    notes: 'Good fit for website development + UI/UX design package.',
    isSample: true,
  });

  repo.createOutreachDraft(userId, {
    prospectId: p1.id,
    companyName: p1.companyName,
    recipientEmail: p1.contactEmail,
    subject: 'Streamlining B2B onboarding at Kaveri FinOps',
    body: `Hi Ananya,\n\nI noticed Kaveri FinOps Systems is scaling client onboarding for mid-market Indian manufacturers in Bengaluru.\n\nWe help FinTech product teams automate document intake and GST reconciliation workflows using tailored AI pipelines—cutting manual onboarding time without disrupting existing ERP setups.\n\nIf helpful, I can share a concise 3-step blueprint tailored to your current workflow. Would you be open to a brief 15-minute chat next week?\n\nBest regards,\nAURA Workspace`,
    recommendedService: 'AI automation',
    personalizationExplanation:
      'References Kaveri FinOps Systems’ Bengaluru base, B2B manufacturing GST focus, and observed onboarding expansion signals.',
    sources: p1.sourceUrls,
  });

  repo.createTask(userId, {
    title: 'Sample Pipeline: Score Bengaluru FinTech Prospects',
    description: 'Evaluated initial sample accounts against AI automation and web development service weights.',
    steps: [
      { id: 's1', title: 'Load saved prospect profiles', toolName: 'search_prospect_database', status: 'COMPLETED' },
      { id: 's2', title: 'Compute 0-100 service-fit scores', toolName: 'score_and_rank_prospects', status: 'COMPLETED' },
    ],
    status: TaskStatus.COMPLETED,
    priority: 'MEDIUM',
    result: { evaluatedCount: 3, topProspect: p1.companyName },
  });

  repo.createMemory(userId, {
    category: 'profile',
    title: 'Primary Agency Positioning',
    content: 'Focus on AI automation, modern React/TypeScript web platforms, and practical business process automation for B2B companies.',
    source: 'user',
    userApproved: true,
  });

  repo.createMemory(userId, {
    category: 'project',
    title: 'Outreach Tone Preference',
    content: 'Keep outreach emails concise (under 150 words), factual, zero hype, and cite concrete company observations.',
    source: 'user',
    userApproved: true,
  });

  repo.logActivity(userId, 'WORKSPACE_INITIALIZED', 'system', 'Initialized AURA workspace with starter sample prospects and policies.');
}

import {
  ConfidenceLevel,
  ContactPerson,
  DEFAULT_SCORING_WEIGHTS,
  ProspectScoreBreakdown,
  ResearchEvidence,
  ScoreFactorBreakdown,
  ScoringWeights,
} from '../../shared/types';

export interface ScoreableProspect {
  companyName: string;
  website: string;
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
  sourceUrls: string[];
}

export function normalizeDomain(input: string): string {
  if (!input) return '';
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    const withProto = trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : `https://${trimmed}`;
    const url = new URL(withProto);
    return url.hostname.replace(/^www\./, '');
  } catch {
    return trimmed
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0]
      .trim();
  }
}

function normalizeWeights(weights: ScoringWeights): ScoringWeights {
  const sum =
    weights.serviceRelevance +
    weights.industryFit +
    weights.profileCompleteness +
    weights.opportunityEvidence +
    weights.contactAvailability +
    weights.researchConfidence;
  if (sum <= 0) {
    return { ...DEFAULT_SCORING_WEIGHTS };
  }
  return {
    serviceRelevance: (weights.serviceRelevance / sum) * 100,
    industryFit: (weights.industryFit / sum) * 100,
    profileCompleteness: (weights.profileCompleteness / sum) * 100,
    opportunityEvidence: (weights.opportunityEvidence / sum) * 100,
    contactAvailability: (weights.contactAvailability / sum) * 100,
    researchConfidence: (weights.researchConfidence / sum) * 100,
  };
}

export function calculateProspectScore(
  prospect: ScoreableProspect,
  userServices: string[],
  rawWeights: ScoringWeights = DEFAULT_SCORING_WEIGHTS,
): ProspectScoreBreakdown {
  const weights = normalizeWeights(rawWeights);
  const supportingEvidence: string[] = [];
  const missingInformation: string[] = [];

  // 1. Service relevance (0..1)
  let serviceRatio = 0.2;
  let serviceReason = 'No specific offered service matched yet.';
  const normalizedUserServices = userServices.map((s) => s.toLowerCase());
  const rec = (prospect.recommendedService || '').toLowerCase();
  const combinedText = [
    prospect.description,
    prospect.recommendedService,
    ...prospect.opportunitySignals,
    ...prospect.research.observedSignals,
  ]
    .join(' ')
    .toLowerCase();

  if (rec && normalizedUserServices.some((s) => rec.includes(s) || s.includes(rec))) {
    serviceRatio = 0.95;
    serviceReason = `Recommended service "${prospect.recommendedService}" directly aligns with your configured offerings.`;
    supportingEvidence.push(`Direct service match: ${prospect.recommendedService}`);
  } else if (normalizedUserServices.some((s) => combinedText.includes(s.split(' ')[0]))) {
    serviceRatio = 0.7;
    serviceReason = 'Company signals align partially with keywords from your service offerings.';
  } else {
    missingInformation.push('Clear mapping to one of your primary service categories');
  }

  // 2. Industry fit (0..1)
  let industryRatio = 0.2;
  let industryReason = 'Industry classification missing.';
  if (prospect.industry && prospect.industry.trim().length > 1) {
    industryRatio = 0.85;
    industryReason = `Identified sector (${prospect.industry}) supports clear B2B positioning.`;
    supportingEvidence.push(`Industry identified: ${prospect.industry}`);
  } else {
    missingInformation.push('Verified industry classification');
  }

  // 3. Profile completeness (0..1)
  const fields = [
    prospect.companyName,
    prospect.website,
    prospect.country || prospect.location,
    prospect.industry,
    prospect.description,
    prospect.companySize,
  ];
  const filledCount = fields.filter((f) => Boolean(f && f.trim().length > 0)).length;
  const completenessRatio = filledCount / fields.length;
  const profileReason = `${filledCount} of ${fields.length} core company firmographic fields populated.`;
  if (!prospect.website) missingInformation.push('Company website URL');
  if (!prospect.companySize) missingInformation.push('Headcount / company size');

  // 4. Opportunity evidence (0..1) — strictly grounded in observed signals & verified facts
  const verifiedCount = prospect.research.verifiedFacts.length;
  const signalCount = prospect.opportunitySignals.length + prospect.research.observedSignals.length;
  let evidenceRatio = 0.1;
  let evidenceReason = 'Insufficient verified signals of a concrete service need.';
  if (signalCount >= 3 && verifiedCount >= 2) {
    evidenceRatio = 0.95;
    evidenceReason = `${verifiedCount} verified facts and ${signalCount} observed signals support the opportunity thesis.`;
    supportingEvidence.push(...prospect.opportunitySignals.slice(0, 2));
  } else if (signalCount >= 1) {
    evidenceRatio = 0.6;
    evidenceReason = `${signalCount} observed signal(s) noted; additional website verification recommended.`;
    supportingEvidence.push(...prospect.opportunitySignals.slice(0, 1));
  } else {
    missingInformation.push('Observed opportunity signals from public website or product audit');
  }

  // 5. Contact availability (0..1)
  let contactRatio = 0;
  let contactReason = 'No decision-maker contact or email on file.';
  const hasVerifiedEmail =
    Boolean(prospect.contactEmail && prospect.contactEmail.includes('@')) ||
    prospect.contacts.some((c) => c.email && c.emailVerified);
  if (hasVerifiedEmail && prospect.contacts.length > 0) {
    contactRatio = 1.0;
    contactReason = `Decision-maker contact (${prospect.contacts[0].name}) and email available.`;
    supportingEvidence.push(`Contact available: ${prospect.contacts[0].name} (${prospect.contacts[0].title})`);
  } else if (prospect.contactEmail || prospect.contacts.length > 0) {
    contactRatio = 0.6;
    contactReason = prospect.contactEmail
      ? 'Contact email available, though decision-maker role is unverified.'
      : `Decision-maker identified (${prospect.contacts[0].name}), email not yet verified.`;
    if (!prospect.contactEmail) missingInformation.push('Verified contact email address');
  } else {
    missingInformation.push('Relevant decision-maker contact & email');
  }

  // 6. Research confidence (0..1)
  const sourceCount = prospect.sourceUrls.length;
  let confidenceRatio = 0.15;
  let confidenceReason = 'No external source URLs recorded yet.';
  if (sourceCount >= 2 && verifiedCount >= 2) {
    confidenceRatio = 0.95;
    confidenceReason = `Backed by ${sourceCount} cited source URLs and ${verifiedCount} verified facts.`;
  } else if (sourceCount >= 1 || verifiedCount >= 1) {
    confidenceRatio = 0.55;
    confidenceReason = 'Partially sourced; run deeper web research to strengthen confidence.';
  } else {
    missingInformation.push('Primary source URLs for research claims');
  }

  const makeRow = (
    factor: keyof ScoringWeights,
    label: string,
    ratio: number,
    reason: string,
  ): ScoreFactorBreakdown => {
    const maxScore = Math.round(weights[factor] * 10) / 10;
    const score = Math.round(ratio * weights[factor] * 10) / 10;
    return { factor, label, score, maxScore, weight: Math.round(weights[factor]), reason };
  };

  const breakdown: ScoreFactorBreakdown[] = [
    makeRow('serviceRelevance', 'Service Relevance', serviceRatio, serviceReason),
    makeRow('industryFit', 'Industry Fit', industryRatio, industryReason),
    makeRow('profileCompleteness', 'Profile Completeness', completenessRatio, profileReason),
    makeRow('opportunityEvidence', 'Opportunity Evidence', evidenceRatio, evidenceReason),
    makeRow('contactAvailability', 'Contact Availability', contactRatio, contactReason),
    makeRow('researchConfidence', 'Research Confidence', confidenceRatio, confidenceReason),
  ];

  const overallScore = Math.min(
    100,
    Math.max(
      0,
      Math.round(breakdown.reduce((acc, item) => acc + item.score, 0)),
    ),
  );

  let confidenceLevel: ConfidenceLevel = 'Low';
  if (sourceCount >= 2 && verifiedCount >= 2 && filledCount >= 5) {
    confidenceLevel = 'High';
  } else if (sourceCount >= 1 || verifiedCount >= 1 || filledCount >= 4) {
    confidenceLevel = 'Medium';
  }

  return {
    overallScore,
    confidenceLevel,
    breakdown,
    supportingEvidence,
    missingInformation,
    disclaimer:
      'Prospect-fit score measures alignment with your configured services and evidence completeness. It is not a guarantee of buying intent or conversion.',
  };
}

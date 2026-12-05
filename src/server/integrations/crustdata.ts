import { ContactPerson, OutreachStatus, Prospect } from '../../shared/types';
import { normalizeDomain } from '../domain/scoring';

const CRUSTDATA_BASE = 'https://api.crustdata.com';
const CRUSTDATA_API_VERSION = '2025-11-01';

export interface CrustdataSearchParams {
  country?: string;
  industry?: string;
  keywords?: string;
  companySize?: string;
  limit?: number;
}

export interface NormalizedCrustdataCompany {
  companyName: string;
  website: string;
  country: string;
  location: string;
  industry: string;
  description: string;
  companySize: string;
  contacts: ContactPerson[];
  contactEmail: string;
  verifiedFacts: string[];
  observedSignals: string[];
  sourceUrls: string[];
}

export interface CrustdataClient {
  testConnection(apiKey: string): Promise<{ ok: boolean; message: string }>;
  searchCompanies(
    apiKey: string,
    params: CrustdataSearchParams,
  ): Promise<{ companies: NormalizedCrustdataCompany[]; creditsEstimated: number }>;
  enrichCompany(
    apiKey: string,
    domain: string,
  ): Promise<{ company: NormalizedCrustdataCompany | null; creditsEstimated: number }>;
}

function normalizeCountryFilter(country: string): string[] {
  const trimmed = country.trim();
  const lower = trimmed.toLowerCase();
  if (lower === 'united states' || lower === 'us' || lower === 'usa' || lower === 'u.s.') {
    return ['USA', 'United States'];
  }
  if (lower === 'uk' || lower === 'united kingdom') {
    return ['United Kingdom', 'UK'];
  }
  return [trimmed];
}

function buildSearchPayload(params: CrustdataSearchParams): Record<string, unknown> {
  const limit = Math.min(Math.max(params.limit ?? 8, 1), 25);
  const conditions: Array<Record<string, unknown>> = [];

  if (params.country && params.country.trim()) {
    conditions.push({
      field: 'locations.country',
      type: 'in',
      value: normalizeCountryFilter(params.country),
    });
  }

  const queryParts = [params.industry, params.keywords]
    .map((s) => (s || '').trim())
    .filter(Boolean);

  const filters =
    conditions.length === 1
      ? conditions[0]
      : conditions.length > 1
        ? { op: 'and', conditions }
        : queryParts.length === 0
          ? { field: 'basic_info.name', type: '!=', value: '' }
          : undefined;

  const payload: Record<string, unknown> = {
    fields: [
      'crustdata_company_id',
      'basic_info.name',
      'basic_info.primary_domain',
      'basic_info.website',
      'basic_info.description',
      'basic_info.employee_count_range',
      'locations.headquarters',
      'locations.country',
      'locations.city',
      'locations.state',
      'headcount.total',
    ],
    limit,
  };

  if (filters) {
    payload.filters = filters;
  }

  if (queryParts.length > 0) {
    payload.search = {
      query: queryParts.join(' '),
      mode: 'hybrid',
    };
  }

  return payload;
}

export function normalizeCrustdataRecord(raw: Record<string, unknown>): NormalizedCrustdataCompany {
  const basic = (raw.basic_info as Record<string, unknown>) || raw;
  const locations = (raw.locations as Record<string, unknown>) || {};
  const hq = (raw.headquarters as Record<string, unknown>) || {};
  const taxonomy = (raw.taxonomy as Record<string, unknown>) || {};
  const headcount = (raw.headcount as Record<string, unknown>) || {};

  const companyName = String(
    basic.name || raw.company_name || raw.name || 'Unknown Company',
  );
  const rawDomain = String(
    basic.primary_domain || basic.website || raw.company_website_domain || raw.website || '',
  );
  const website = rawDomain
    ? rawDomain.startsWith('http')
      ? rawDomain
      : `https://${rawDomain}`
    : '';
  const country = String(locations.country || hq.country || raw.hq_country || '');
  const city = String(locations.city || hq.city || raw.hq_city || '');
  const state = String(locations.state || hq.state || '');
  const hqString = typeof locations.headquarters === 'string' ? locations.headquarters : '';
  const location = [city, state, country].filter(Boolean).join(', ') || hqString;
  const industriesArr = Array.isArray(basic.industries)
    ? basic.industries
    : Array.isArray(taxonomy.industries)
      ? taxonomy.industries
      : Array.isArray(raw.industries)
        ? raw.industries
        : [];
  const industry = String(industriesArr[0] || taxonomy.professional_network_industry || raw.industry || '');
  const description = String(basic.description || raw.company_description || '');
  const empRange = basic.employee_count_range ? String(basic.employee_count_range) : '';
  const empCount = headcount.total ?? raw.employee_count ?? raw.headcount ?? '';
  const companySize = empCount ? `${empCount} employees` : empRange ? `${empRange} employees` : '';

  const verifiedFacts: string[] = [];
  if (location) verifiedFacts.push(`Headquarters: ${location}`);
  if (industry) verifiedFacts.push(`Primary sector: ${industry}`);
  if (companySize) verifiedFacts.push(`Reported headcount: ${companySize}`);

  const sourceUrls: string[] = [];
  if (website) sourceUrls.push(website);
  if (typeof basic.linkedin_url === 'string' && basic.linkedin_url) {
    sourceUrls.push(basic.linkedin_url);
  }

  return {
    companyName,
    website,
    country,
    location,
    industry,
    description,
    companySize,
    contacts: [],
    contactEmail: '',
    verifiedFacts,
    observedSignals: [],
    sourceUrls,
  };
}

export class LiveCrustdataClient implements CrustdataClient {
  private fetchImpl: typeof fetch;

  constructor(fetchImpl: typeof fetch = fetch) {
    this.fetchImpl = fetchImpl;
  }

  private async fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 15_000): Promise<Response> {
    try {
      return await this.fetchImpl(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        throw new Error('Crustdata request timed out. Please try again shortly.');
      }
      throw err;
    }
  }

  async testConnection(apiKey: string): Promise<{ ok: boolean; message: string }> {
    const resp = await this.fetchWithTimeout(
      `${CRUSTDATA_BASE}/company/search`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'x-api-version': CRUSTDATA_API_VERSION,
        },
        body: JSON.stringify({
          filters: { field: 'basic_info.name', type: '=', value: 'Crustdata' },
          fields: ['basic_info.name', 'basic_info.primary_domain'],
          limit: 1,
        }),
      },
      12_000,
    );

    if (resp.status === 401 || resp.status === 403) {
      return { ok: false, message: 'Crustdata rejected the API key or lacks required permissions.' };
    }
    if (resp.status === 429) {
      return { ok: false, message: 'Crustdata rate limit reached. Try again shortly.' };
    }
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      return { ok: false, message: `Crustdata returned HTTP ${resp.status}: ${txt.slice(0, 160)}` };
    }
    return { ok: true, message: 'Crustdata connection verified (1-record test query succeeded).' };
  }

  async searchCompanies(
    apiKey: string,
    params: CrustdataSearchParams,
  ): Promise<{ companies: NormalizedCrustdataCompany[]; creditsEstimated: number }> {
    const body = buildSearchPayload(params);

    const resp = await this.fetchWithTimeout(
      `${CRUSTDATA_BASE}/company/search`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'x-api-version': CRUSTDATA_API_VERSION,
        },
        body: JSON.stringify(body),
      },
      18_000,
    );

    if (resp.status === 401 || resp.status === 403) {
      throw new Error('Crustdata API key is unauthorized or lacks company search permission.');
    }
    if (resp.status === 429) {
      throw new Error('Crustdata rate limit exceeded. Wait before issuing more discovery requests.');
    }
    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      throw new Error(`Crustdata company search failed (${resp.status}): ${detail.slice(0, 1200)}`);
    }

    const data = (await resp.json()) as { companies?: Array<Record<string, unknown>>; data?: Array<Record<string, unknown>> };
    const rows = Array.isArray(data.companies)
      ? data.companies
      : Array.isArray(data.data)
        ? data.data
        : Array.isArray(data)
          ? (data as Array<Record<string, unknown>>)
          : [];

    const companies = rows.map(normalizeCrustdataRecord);
    return {
      companies,
      creditsEstimated: companies.length,
    };
  }

  async enrichCompany(
    apiKey: string,
    domain: string,
  ): Promise<{ company: NormalizedCrustdataCompany | null; creditsEstimated: number }> {
    const cleanDomain = normalizeDomain(domain);
    const resp = await this.fetchWithTimeout(
      `${CRUSTDATA_BASE}/company/enrich`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          domains: [cleanDomain],
        }),
      },
      18_000,
    );

    if (resp.status === 401 || resp.status === 403) {
      throw new Error('Crustdata enrichment permission denied or invalid API key.');
    }
    if (resp.status === 429) {
      throw new Error('Crustdata rate limit exceeded.');
    }
    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      throw new Error(`Crustdata enrichment failed (${resp.status}): ${detail.slice(0, 200)}`);
    }

    const payload = (await resp.json()) as unknown;
    const first = Array.isArray(payload)
      ? (payload[0] as Record<string, unknown> | undefined)
      : (payload as { companies?: Array<Record<string, unknown>> })?.companies?.[0] ||
        (payload as Record<string, unknown>);

    if (!first) {
      return { company: null, creditsEstimated: 0 };
    }
    return {
      company: normalizeCrustdataRecord(first),
      creditsEstimated: 1,
    };
  }
}

export function crustdataCompanyToProspectInput(
  c: NormalizedCrustdataCompany,
  recommendedService: string,
): Omit<Prospect, 'id' | 'userId' | 'normalizedDomain' | 'score' | 'scoreBreakdown' | 'confidenceLevel' | 'discoveredAt' | 'updatedAt'> {
  return {
    companyName: c.companyName,
    website: c.website,
    country: c.country,
    location: c.location,
    industry: c.industry,
    description: c.description,
    companySize: c.companySize,
    contacts: c.contacts,
    contactEmail: c.contactEmail,
    research: {
      summary: c.description || `Company profile retrieved from Crustdata for ${c.companyName}.`,
      verifiedFacts: c.verifiedFacts,
      observedSignals: c.observedSignals,
      aiHypotheses: [],
    },
    opportunitySignals: c.observedSignals,
    recommendedService,
    sourceUrls: c.sourceUrls,
    outreachStatus: OutreachStatus.NOT_CONTACTED,
    notes: '',
    isSample: false,
  };
}

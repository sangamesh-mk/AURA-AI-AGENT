import { sanitizeUntrustedWebContent, validateSafePublicUrl } from '../domain/security';

const OLOSTEP_BASE = 'https://api.olostep.com/v1';

export interface OlostepSearchResult {
  url: string;
  title: string;
  snippet: string;
  markdownContent?: string;
}

export interface OlostepScrapeResult {
  url: string;
  markdownContent: string;
  title?: string;
}

export interface OlostepClient {
  testConnection(apiKey: string): Promise<{ ok: boolean; message: string }>;
  searchWeb(apiKey: string, query: string, limit?: number): Promise<OlostepSearchResult[]>;
  scrapeUrl(apiKey: string, url: string): Promise<OlostepScrapeResult>;
}

export class LiveOlostepClient implements OlostepClient {
  private fetchImpl: typeof fetch;

  constructor(fetchImpl: typeof fetch = fetch) {
    this.fetchImpl = fetchImpl;
  }

  private async fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 18_000): Promise<Response> {
    try {
      return await this.fetchImpl(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        throw new Error('Olostep request timed out. Please try again shortly.');
      }
      throw err;
    }
  }

  async testConnection(apiKey: string): Promise<{ ok: boolean; message: string }> {
    const resp = await this.fetchWithTimeout(
      `${OLOSTEP_BASE}/searches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          query: 'example.com',
          limit: 1,
          fast_mode: true,
        }),
      },
      12_000,
    );

    if (resp.status === 401 || resp.status === 403) {
      return { ok: false, message: 'Olostep rejected the API key.' };
    }
    if (resp.status === 429) {
      return { ok: false, message: 'Olostep rate limit reached.' };
    }
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      return { ok: false, message: `Olostep returned HTTP ${resp.status}: ${txt.slice(0, 160)}` };
    }
    return { ok: true, message: 'Olostep API connection verified.' };
  }

  async searchWeb(apiKey: string, query: string, limit = 5): Promise<OlostepSearchResult[]> {
    const resp = await this.fetchWithTimeout(
      `${OLOSTEP_BASE}/searches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          query,
          limit: Math.min(Math.max(limit, 1), 15),
          fast_mode: true,
        }),
      },
      12_000,
    );

    if (resp.status === 401 || resp.status === 403) {
      throw new Error('Olostep API key is unauthorized.');
    }
    if (resp.status === 429) {
      throw new Error('Olostep rate limit exceeded.');
    }
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`Olostep search failed (${resp.status}): ${txt.slice(0, 200)}`);
    }

    const json = (await resp.json().catch(() => {
      throw new Error('Olostep search returned an unreadable response.');
    })) as {
      result?: {
        links?: Array<Record<string, unknown>>;
        results?: Array<Record<string, unknown>>;
      };
      links?: Array<Record<string, unknown>>;
      results?: Array<Record<string, unknown>>;
      data?: Array<Record<string, unknown>>;
    };
    const rawList =
      json.result?.links ||
      json.result?.results ||
      json.links ||
      json.results ||
      json.data ||
      [];

    return rawList
      .map((item) => {
        const url = String(item.url || item.link || '');
        const title = String(item.title || url);
        const snippet = sanitizeUntrustedWebContent(
          String(item.description || item.snippet || item.text || ''),
          1200,
        );
        const md = item.markdown_content
          ? sanitizeUntrustedWebContent(String(item.markdown_content), 4000)
          : undefined;
        return { url, title, snippet, markdownContent: md };
      })
      .filter((r) => Boolean(r.url));
  }

  async scrapeUrl(apiKey: string, rawUrl: string): Promise<OlostepScrapeResult> {
    const normalizedInput =
      rawUrl.trim() && !/^https?:\/\//i.test(rawUrl.trim())
        ? `https://${rawUrl.trim()}`
        : rawUrl.trim();
    const safeUrl = validateSafePublicUrl(normalizedInput);
    const resp = await this.fetchWithTimeout(
      `${OLOSTEP_BASE}/scrapes`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          url_to_scrape: safeUrl.toString(),
          formats: ['markdown'],
        }),
      },
      12_000,
    );

    if (resp.status === 401 || resp.status === 403) {
      throw new Error('Olostep API key is unauthorized.');
    }
    if (resp.status === 429) {
      throw new Error('Olostep rate limit exceeded.');
    }
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`Olostep scrape failed (${resp.status}): ${txt.slice(0, 200)}`);
    }

    const json = (await resp.json().catch(() => {
      throw new Error('Olostep scrape returned an unreadable response.');
    })) as {
      result?: { markdown_content?: string; page_metadata?: { title?: string } };
      markdown_content?: string;
    };
    const rawMd = json.result?.markdown_content || json.markdown_content || '';
    return {
      url: safeUrl.toString(),
      title: json.result?.page_metadata?.title,
      markdownContent: sanitizeUntrustedWebContent(rawMd, 6000),
    };
  }
}

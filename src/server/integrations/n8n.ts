import { validateSafePublicUrl } from '../domain/security';

export interface N8nClient {
  testConnection(baseUrl: string, apiKey?: string): Promise<{ ok: boolean; message: string }>;
  triggerWebhook(params: {
    webhookUrl: string;
    method: 'POST' | 'GET';
    payload: Record<string, unknown>;
    authHeaderName?: string;
    authHeaderValue?: string;
  }): Promise<{ ok: boolean; status: number; output: string }>;
}

export class LiveN8nClient implements N8nClient {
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
        throw new Error('n8n request timed out. Please verify the n8n instance is reachable.');
      }
      throw err;
    }
  }

  async testConnection(baseUrl: string, apiKey?: string): Promise<{ ok: boolean; message: string }> {
    const safeUrl = validateSafePublicUrl(baseUrl);
    const endpoint = `${safeUrl.origin}/api/v1/workflows?limit=1`;
    const headers: Record<string, string> = {};
    if (apiKey) {
      headers['X-N8N-API-KEY'] = apiKey;
    }
    const resp = await this.fetchWithTimeout(endpoint, { method: 'GET', headers }, 12_000);
    if (resp.status === 401 || resp.status === 403) {
      return { ok: false, message: 'n8n rejected the X-N8N-API-KEY header.' };
    }
    if (!resp.ok) {
      return { ok: false, message: `n8n REST API responded with HTTP ${resp.status}. Note: Webhook triggers can still work independently.` };
    }
    return { ok: true, message: 'n8n REST API connection verified.' };
  }

  async triggerWebhook(params: {
    webhookUrl: string;
    method: 'POST' | 'GET';
    payload: Record<string, unknown>;
    authHeaderName?: string;
    authHeaderValue?: string;
  }): Promise<{ ok: boolean; status: number; output: string }> {
    const safeUrl = validateSafePublicUrl(params.webhookUrl);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (params.authHeaderName && params.authHeaderValue) {
      headers[params.authHeaderName] = params.authHeaderValue;
    }

    const resp = await this.fetchWithTimeout(
      safeUrl.toString(),
      {
        method: params.method,
        headers,
        ...(params.method === 'POST' ? { body: JSON.stringify(params.payload) } : {}),
      },
      18_000,
    );

    const text = await resp.text().catch(() => '');
    return {
      ok: resp.ok,
      status: resp.status,
      output: text.slice(0, 2000),
    };
  }
}

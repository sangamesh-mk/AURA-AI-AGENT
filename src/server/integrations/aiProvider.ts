import { FunctionDeclaration, GenerateContentResponse, GoogleGenAI } from '@google/genai';

export interface ProviderMessage {
  role: 'user' | 'model';
  parts: Array<Record<string, unknown>>;
}

export interface AIProviderConfig {
  providerName: string;
  model: string;
  configured: boolean;
}

export interface ToolCallResult {
  text: string;
  functionCalls: Array<{
    id?: string;
    name: string;
    args: Record<string, unknown>;
  }>;
  rawModelContent?: Record<string, unknown>;
}

export interface AIProvider {
  getConfig(): AIProviderConfig;
  chat(params: {
    systemInstruction: string;
    contents: ProviderMessage[] | string;
    jsonMode?: boolean;
    timeoutMs?: number;
  }): Promise<{ text: string }>;
  generateWithTools(params: {
    systemInstruction: string;
    contents: ProviderMessage[];
    functionDeclarations: FunctionDeclaration[];
    timeoutMs?: number;
  }): Promise<ToolCallResult>;
  streamChat?(params: {
    systemInstruction: string;
    contents: ProviderMessage[] | string;
  }): AsyncIterable<string>;
}

export class AIProviderError extends Error {
  public readonly code: string;
  public readonly retryable: boolean;

  constructor(message: string, code = 'AI_PROVIDER_ERROR', retryable = false) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

const DEFAULT_PRIMARY_MODEL = 'gemini-4-hydrogen';
const DEFAULT_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class GeminiProvider implements AIProvider {
  private readonly model: string;
  private readonly fallbackModel: string;

  constructor(model?: string, fallbackModel?: string) {
    this.model = model || process.env.GEMINI_MODEL || DEFAULT_PRIMARY_MODEL;
    const configuredFallback =
      fallbackModel !== undefined ? fallbackModel : process.env.GEMINI_FALLBACK_MODEL;
    this.fallbackModel =
      configuredFallback !== undefined ? configuredFallback : DEFAULT_FALLBACK_MODEL;
  }

  private createClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      throw new AIProviderError(
        'Gemini API key is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets.',
        'MISSING_API_KEY',
        false,
      );
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  getConfig(): AIProviderConfig {
    const apiKey = process.env.GEMINI_API_KEY;
    return {
      providerName: 'Google Gemini',
      model: this.model,
      configured: Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY'),
    };
  }

  private normalizeError(err: unknown): AIProviderError {
    if (err instanceof AIProviderError) return err;
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      return new AIProviderError(
        'Gemini rate limit or quota exceeded. Please wait briefly and retry.',
        'RATE_LIMITED',
        true,
      );
    }
    if (
      msg.includes('503') ||
      msg.includes('502') ||
      msg.includes('504') ||
      msg.includes('UNAVAILABLE') ||
      msg.toLowerCase().includes('overloaded')
    ) {
      return new AIProviderError(
        'Gemini model is temporarily overloaded. You can safely retry in a few seconds.',
        'MODEL_OVERLOADED',
        true,
      );
    }
    if (
      msg.includes('404') ||
      msg.includes('NOT_FOUND') ||
      msg.toLowerCase().includes('model not found')
    ) {
      return new AIProviderError(msg || 'Requested Gemini model is unavailable.', 'MODEL_NOT_FOUND', false);
    }
    if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
      return new AIProviderError(
        'Gemini API key was rejected. Check GEMINI_API_KEY in Settings > Secrets.',
        'INVALID_API_KEY',
        false,
      );
    }
    return new AIProviderError(msg || 'Unexpected AI provider error.', 'AI_ERROR', true);
  }

  private async withTimeout<T>(promise: Promise<T>, ms = 12_000): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new AIProviderError(
                'Gemini request timed out waiting for a response. You can safely retry.',
                'TIMEOUT',
                true,
              ),
            );
          }, ms);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async executeWithResilience<T>(
    operation: (modelName: string) => Promise<T>,
    totalBudgetMs = 17_000,
  ): Promise<T> {
    const deadline = Date.now() + Math.max(3_000, totalBudgetMs);
    let lastPrimaryError: AIProviderError | null = null;

    const primaryTimeout = Math.max(2_500, Math.min(10_000, deadline - Date.now()));
    try {
      return await this.withTimeout(operation(this.model), primaryTimeout);
    } catch (err) {
      const normalized = this.normalizeError(err);
      lastPrimaryError = normalized;
      if (!normalized.retryable) {
        throw normalized;
      }
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs < 2_500) {
      throw lastPrimaryError || new AIProviderError('Gemini request timed out.', 'TIMEOUT', true);
    }

    // Try secondary fallback model (or brief single retry if no distinct fallback) within remaining budget.
    const nextModel =
      this.fallbackModel && this.fallbackModel !== this.model ? this.fallbackModel : this.model;
    if (nextModel === this.model) {
      await sleep(Math.min(350, Math.max(0, remainingMs - 2_000)));
    }
    const retryBudget = Math.max(2_000, deadline - Date.now());
    try {
      return await this.withTimeout(operation(nextModel), retryBudget);
    } catch (fallbackErr) {
      const normalizedFallback = this.normalizeError(fallbackErr);
      if (normalizedFallback.code === 'MODEL_NOT_FOUND' || normalizedFallback.code === 'INVALID_API_KEY') {
        throw lastPrimaryError;
      }
      throw normalizedFallback;
    }
  }

  async chat(params: {
    systemInstruction: string;
    contents: ProviderMessage[] | string;
    jsonMode?: boolean;
    timeoutMs?: number;
  }): Promise<{ text: string }> {
    const ai = this.createClient();
    return this.executeWithResilience(async (modelName) => {
      const response: GenerateContentResponse = await ai.models.generateContent({
        model: modelName,
        contents: params.contents as never,
        config: {
          systemInstruction: params.systemInstruction,
          ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      });
      return { text: response.text ?? '' };
    }, params.timeoutMs);
  }

  async generateWithTools(params: {
    systemInstruction: string;
    contents: ProviderMessage[];
    functionDeclarations: FunctionDeclaration[];
    timeoutMs?: number;
  }): Promise<ToolCallResult> {
    const ai = this.createClient();
    const hasTools = params.functionDeclarations.length > 0;
    return this.executeWithResilience(async (modelName) => {
      const response: GenerateContentResponse = await ai.models.generateContent({
        model: modelName,
        contents: params.contents as never,
        config: {
          systemInstruction: params.systemInstruction,
          ...(hasTools ? { tools: [{ functionDeclarations: params.functionDeclarations }] } : {}),
        },
      });

      const rawCalls = response.functionCalls ?? [];
      const functionCalls = rawCalls.map((fc) => ({
        id: fc.id,
        name: fc.name ?? '',
        args: (fc.args ?? {}) as Record<string, unknown>,
      }));

      return {
        text: response.text ?? '',
        functionCalls,
        rawModelContent: response.candidates?.[0]?.content as Record<string, unknown> | undefined,
      };
    }, params.timeoutMs);
  }

  async *streamChat(params: {
    systemInstruction: string;
    contents: ProviderMessage[] | string;
  }): AsyncIterable<string> {
    const ai = this.createClient();
    try {
      const stream = await ai.models.generateContentStream({
        model: this.model,
        contents: params.contents as never,
        config: {
          systemInstruction: params.systemInstruction,
        },
      });
      for await (const chunk of stream) {
        const c = chunk as GenerateContentResponse;
        if (c.text) {
          yield c.text;
        }
      }
    } catch (err) {
      throw this.normalizeError(err);
    }
  }
}

export function createDefaultAIProvider(): AIProvider {
  return new GeminiProvider(
    process.env.GEMINI_MODEL || DEFAULT_PRIMARY_MODEL,
    process.env.GEMINI_FALLBACK_MODEL,
  );
}

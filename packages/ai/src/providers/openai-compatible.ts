import type {
  Capability,
  ModelEntry,
  Provider,
  ProviderId,
  ProviderRequest,
  ProviderResponse,
  TokenUsage,
  ToolCall,
} from '../types';

/**
 * One adapter, six vendors.
 *
 * Hugging Face's router, DashScope's compatible mode, NVIDIA NIM, OpenRouter,
 * Groq, Together and llama.cpp all speak the same /chat/completions shape, so
 * the difference between them is a base URL, a key and a model id. Writing six
 * near-identical clients would be six places to fix the same bug.
 */
export interface OpenAiCompatibleOptions {
  id: ProviderId;
  label: string;
  baseUrl: string;
  apiKey: string | undefined;
  paid: boolean;
  entries: Partial<Record<Capability, ModelEntry>>;
  extraHeaders?: Record<string, string>;
  /** llama.cpp needs no key; every hosted vendor does. */
  requiresKey: boolean;
  fetchImpl?: typeof fetch;
}

interface RawToolCall {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

interface RawCompletion {
  choices?: Array<{
    message?: { content?: string | null; tool_calls?: RawToolCall[] };
    finish_reason?: string;
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  error?: { message?: string; type?: string } | string;
}

export class ProviderHttpError extends Error {
  constructor(
    readonly provider: ProviderId,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ProviderHttpError';
  }
}

function parseArguments(raw: string | undefined): Record<string, unknown> {
  if (!raw || raw.trim().length === 0) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    // A model that emits broken JSON gets an empty argument object and the
    // tool layer rejects the call by name, rather than crashing the run.
    return {};
  }
}

export class OpenAiCompatibleProvider implements Provider {
  readonly id: ProviderId;
  readonly label: string;
  readonly paid: boolean;
  private readonly options: OpenAiCompatibleOptions;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OpenAiCompatibleOptions) {
    this.options = options;
    this.id = options.id;
    this.label = options.label;
    this.paid = options.paid;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  hasCredentials(): boolean {
    if (!this.options.requiresKey) return true;
    return typeof this.options.apiKey === 'string' && this.options.apiKey.length > 0;
  }

  entryFor(capability: Capability): ModelEntry | undefined {
    return this.options.entries[capability];
  }

  async complete(
    entry: ModelEntry,
    request: ProviderRequest,
    options: { timeoutMs: number },
  ): Promise<ProviderResponse> {
    const baseUrl = (entry.baseUrl ?? this.options.baseUrl).replace(/\/$/, '');
    const body: Record<string, unknown> = {
      model: entry.model,
      messages: request.messages.map((message) => {
        if (message.role === 'assistant' && message.toolCalls && message.toolCalls.length > 0) {
          return {
            role: 'assistant',
            content: message.content.length > 0 ? message.content : null,
            tool_calls: message.toolCalls.map((call) => ({
              id: call.id,
              type: 'function',
              function: { name: call.name, arguments: JSON.stringify(call.arguments) },
            })),
          };
        }
        if (message.role === 'tool') {
          return { role: 'tool', tool_call_id: message.toolCallId, content: message.content };
        }
        return { role: message.role, content: message.content };
      }),
      temperature: request.temperature,
      max_tokens: request.maxTokens,
      stream: false,
    };
    if (request.tools && request.tools.length > 0 && entry.supportsTools) {
      body.tools = request.tools.map((tool) => ({
        type: 'function',
        function: { name: tool.name, description: tool.description, parameters: tool.parameters },
      }));
      body.tool_choice = 'auto';
    }

    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json',
      ...this.options.extraHeaders,
    };
    if (this.options.apiKey) headers.authorization = `Bearer ${this.options.apiKey}`;

    const response = await this.fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(options.timeoutMs),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new ProviderHttpError(this.id, response.status, `${this.id} returned ${response.status}: ${text.slice(0, 300)}`);
    }

    const json = (await response.json()) as RawCompletion;
    if (json.error) {
      const message = typeof json.error === 'string' ? json.error : (json.error.message ?? 'provider error');
      throw new ProviderHttpError(this.id, 200, `${this.id}: ${message}`);
    }
    const choice = json.choices?.[0];
    const message = choice?.message ?? {};
    const toolCalls: ToolCall[] = (message.tool_calls ?? [])
      .filter((call) => typeof call.function?.name === 'string')
      .map((call, index) => ({
        id: call.id ?? `call_${index}`,
        name: call.function?.name ?? 'unknown',
        arguments: parseArguments(call.function?.arguments),
      }));

    const usage: TokenUsage = {
      promptTokens: json.usage?.prompt_tokens ?? 0,
      completionTokens: json.usage?.completion_tokens ?? 0,
      totalTokens:
        json.usage?.total_tokens ?? (json.usage?.prompt_tokens ?? 0) + (json.usage?.completion_tokens ?? 0),
    };

    return {
      text: typeof message.content === 'string' ? message.content : '',
      toolCalls,
      usage,
      finishReason: choice?.finish_reason ?? 'stop',
    };
  }
}

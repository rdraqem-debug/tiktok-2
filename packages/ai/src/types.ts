/**
 * One vocabulary for every model call in the system.
 *
 * The rule the callers live by: they ask for a capability ("fast", "balanced",
 * "reasoning"), never for a provider or a vendor model name. Which provider
 * answered is recorded in the usage row, not returned to the caller, so a
 * caller cannot start depending on one vendor by accident.
 */
export type ProviderId =
  | 'llamacpp'
  | 'huggingface'
  | 'dashscope'
  | 'nvidia'
  | 'openrouter'
  | 'groq'
  | 'together';

export const PROVIDER_IDS: readonly ProviderId[] = [
  'llamacpp',
  'huggingface',
  'dashscope',
  'nvidia',
  'openrouter',
  'groq',
  'together',
];

/** What the caller needs, not who provides it. */
export type Capability = 'fast' | 'balanced' | 'reasoning' | 'local';

export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ChatMessage {
  role: MessageRole;
  content: string;
  /** Set on assistant messages that asked for tools. */
  toolCalls?: ToolCall[];
  /** Set on tool messages: which call this answers. */
  toolCallId?: string;
  name?: string;
}

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema for the arguments. */
  parameters: Record<string, unknown>;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface ChatRequest {
  messages: ChatMessage[];
  tools?: ToolSpec[];
  capability?: Capability;
  temperature?: number;
  maxTokens?: number;
  /** Who is asking, for the usage row: "agent:analyst", "api:summary", ... */
  caller: string;
  metadata?: Record<string, unknown>;
}

/**
 * What a caller gets back. No provider, no model: a caller that can see which
 * vendor answered will eventually special-case it.
 */
export interface ChatAnswer {
  text: string;
  toolCalls: ToolCall[];
  usage: TokenUsage;
  costUsd: number;
  latencyMs: number;
  finishReason: string;
}

/** One row per attempt, success or failure. This is the audit trail of spend. */
export interface CallRecord {
  at: Date;
  caller: string;
  capability: Capability;
  provider: ProviderId;
  model: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  latencyMs: number;
  outcome: 'ok' | 'error';
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface UsageSink {
  record(entry: CallRecord): Promise<void> | void;
  /** Spend since a timestamp, in USD, from the same rows the sink writes. */
  spentSince(since: Date): Promise<number>;
}

export interface ModelEntry {
  /** The provider's own model id. */
  model: string;
  /** Where to reach it, when one provider id serves more than one endpoint. */
  baseUrl?: string;
  /** USD per million input tokens. An estimate, not a contract. */
  priceInPerM: number;
  /** USD per million output tokens. An estimate, not a contract. */
  priceOutPerM: number;
  contextWindow: number;
  supportsTools: boolean;
}

export interface ProviderRequest {
  messages: ChatMessage[];
  tools?: ToolSpec[];
  temperature: number;
  maxTokens: number;
}

export interface ProviderResponse {
  text: string;
  toolCalls: ToolCall[];
  usage: TokenUsage;
  finishReason: string;
}

export interface Provider {
  readonly id: ProviderId;
  readonly label: string;
  /** True when calls to this provider cost money. */
  readonly paid: boolean;
  /** False when the key is missing: the gateway skips it instead of failing. */
  hasCredentials(): boolean;
  entryFor(capability: Capability): ModelEntry | undefined;
  complete(entry: ModelEntry, request: ProviderRequest, options: { timeoutMs: number }): Promise<ProviderResponse>;
}

export interface ProviderDescriptor {
  id: ProviderId;
  label: string;
  paid: boolean;
  configured: boolean;
  capabilities: Capability[];
  models: Partial<Record<Capability, string>>;
}

/** Every provider failed. The attempts say why, in order. */
export class NoProviderAvailableError extends Error {
  constructor(
    message: string,
    readonly attempts: Array<{ provider: ProviderId; reason: string }>,
  ) {
    super(message);
    this.name = 'NoProviderAvailableError';
  }
}

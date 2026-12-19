import type { Logger } from '@raqeem/shared';
import type { AiSettings } from './config';
import { DEFAULT_CAPABILITY } from './config';
import { buildProviders, capabilitiesOf } from './providers';
import { ProviderHttpError } from './providers/openai-compatible';
import {
  NoProviderAvailableError,
  type CallRecord,
  type Capability,
  type ChatAnswer,
  type ChatRequest,
  type ModelEntry,
  type Provider,
  type ProviderDescriptor,
  type ProviderId,
  type UsageSink,
} from './types';

export interface GatewayOptions {
  settings: AiSettings;
  sink: UsageSink;
  logger: Logger;
  providers?: Provider[];
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function costOf(entry: ModelEntry, promptTokens: number, completionTokens: number): number {
  const cost = (promptTokens / 1_000_000) * entry.priceInPerM + (completionTokens / 1_000_000) * entry.priceOutPerM;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

function startOfDay(at: Date): Date {
  const copy = new Date(at.getTime());
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
}

function isRetryable(error: unknown): boolean {
  if (error instanceof ProviderHttpError) {
    return error.status === 429 || error.status >= 500;
  }
  // Timeouts and connection resets arrive as DOMException/TypeError.
  return true;
}

/**
 * The only door to a model.
 *
 * It walks the configured provider order, skips the ones with no key or no
 * entry for the capability, enforces the daily budget before spending anything,
 * retries a provider that is merely busy, and records every attempt. If nothing
 * answers it throws with the attempt list rather than returning a canned reply:
 * a caller must never receive invented text that looks like a model's.
 */
export class ModelGateway {
  private readonly providers: Provider[];
  private readonly settings: AiSettings;
  private readonly sink: UsageSink;
  private readonly logger: Logger;
  private readonly now: () => Date;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: GatewayOptions) {
    this.settings = options.settings;
    this.sink = options.sink;
    this.logger = options.logger;
    this.providers = options.providers ?? buildProviders(options.settings);
    this.now = options.now ?? (() => new Date());
    this.sleep = options.sleep ?? defaultSleep;
  }

  async chat(request: ChatRequest): Promise<ChatAnswer> {
    const capability: Capability = request.capability ?? DEFAULT_CAPABILITY;
    const startedAt = Date.now();
    const spentToday = await this.sink.spentSince(startOfDay(this.now()));
    const attempts: Array<{ provider: ProviderId; reason: string }> = [];

    for (const id of this.settings.routing) {
      const provider = this.providers.find((candidate) => candidate.id === id);
      if (!provider) {
        attempts.push({ provider: id, reason: 'unknown provider' });
        continue;
      }
      const entry = provider.entryFor(capability);
      if (!entry) {
        attempts.push({ provider: id, reason: `no model for capability "${capability}"` });
        continue;
      }
      if (!provider.hasCredentials()) {
        attempts.push({ provider: id, reason: 'no key configured' });
        continue;
      }
      if (provider.paid) {
        if (this.settings.budgetUsdPerDay <= 0) {
          attempts.push({ provider: id, reason: 'paid inference disabled (AI_BUDGET_USD_PER_DAY=0)' });
          continue;
        }
        if (spentToday >= this.settings.budgetUsdPerDay) {
          attempts.push({ provider: id, reason: `daily budget reached ($${spentToday.toFixed(4)})` });
          continue;
        }
      }

      for (let attempt = 1; attempt <= this.settings.maxAttempts; attempt += 1) {
        const attemptStarted = Date.now();
        try {
          const response = await provider.complete(
            entry,
            {
              messages: request.messages,
              ...(request.tools ? { tools: request.tools } : {}),
              temperature: request.temperature ?? this.settings.temperature,
              maxTokens: request.maxTokens ?? this.settings.maxTokens,
            },
            { timeoutMs: this.settings.timeoutMs },
          );
          const latencyMs = Date.now() - attemptStarted;
          const costUsd = costOf(entry, response.usage.promptTokens, response.usage.completionTokens);
          await this.record({
            at: this.now(),
            caller: request.caller,
            capability,
            provider: provider.id,
            model: entry.model,
            promptTokens: response.usage.promptTokens,
            completionTokens: response.usage.completionTokens,
            costUsd,
            latencyMs,
            outcome: 'ok',
            ...(request.metadata ? { metadata: request.metadata } : {}),
          });
          this.logger.info(
            { provider: provider.id, model: entry.model, capability, latencyMs, costUsd, caller: request.caller },
            'model call ok',
          );
          return {
            text: response.text,
            toolCalls: response.toolCalls,
            usage: response.usage,
            costUsd,
            latencyMs: Date.now() - startedAt,
            finishReason: response.finishReason,
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          await this.record({
            at: this.now(),
            caller: request.caller,
            capability,
            provider: provider.id,
            model: entry.model,
            promptTokens: 0,
            completionTokens: 0,
            costUsd: 0,
            latencyMs: Date.now() - attemptStarted,
            outcome: 'error',
            error: message,
          });
          this.logger.warn({ provider: provider.id, attempt, err: message }, 'model call failed');
          if (attempt < this.settings.maxAttempts && isRetryable(error)) {
            await this.sleep(250 * attempt);
            continue;
          }
          attempts.push({ provider: provider.id, reason: message });
          break;
        }
      }
    }

    throw new NoProviderAvailableError(
      `No model answered for capability "${capability}". Tried: ${attempts
        .map((attempt) => `${attempt.provider} (${attempt.reason})`)
        .join('; ')}`,
      attempts,
    );
  }

  /** What exists, what is configured, and what is missing. No secrets in it. */
  describe(): ProviderDescriptor[] {
    return this.providers.map((provider) => {
      const models: ProviderDescriptor['models'] = {};
      for (const capability of ['fast', 'balanced', 'reasoning', 'local'] as Capability[]) {
        const entry = provider.entryFor(capability);
        if (entry) models[capability] = entry.model;
      }
      return {
        id: provider.id,
        label: provider.label,
        paid: provider.paid,
        configured: provider.hasCredentials(),
        capabilities: capabilitiesOf(provider),
        models,
      };
    });
  }

  private async record(entry: CallRecord): Promise<void> {
    try {
      await this.sink.record(entry);
    } catch (error) {
      // A failed usage write must not lose the answer the caller already paid for.
      this.logger.error({ err: error instanceof Error ? error.message : String(error) }, 'usage record failed');
    }
  }
}

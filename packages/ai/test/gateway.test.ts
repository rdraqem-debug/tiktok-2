import { describe, expect, it } from 'vitest';
import { ModelGateway } from '../src/gateway';
import { InMemoryUsageSink } from '../src/usage';
import type { AiSettings } from '../src/config';
import type { Capability, ModelEntry, Provider, ProviderResponse } from '../src/types';

const logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined,
  trace: () => undefined,
  fatal: () => undefined,
  child: () => logger,
} as unknown as ConstructorParameters<typeof ModelGateway>[0]['logger'];

function settings(overrides: Partial<AiSettings> = {}): AiSettings {
  return {
    routing: ['llamacpp'],
    timeoutMs: 1000,
    maxTokens: 128,
    temperature: 0,
    maxAttempts: 1,
    budgetUsdPerDay: 0,
    pricingJson: undefined,
    localSmallBaseUrl: 'http://llama-small:8081/v1',
    endpoints: [
      { id: 'llamacpp', baseUrl: 'http://llama:8080/v1', apiKey: undefined, keyVariable: undefined, paid: false },
    ],
    missingKeys: [],
    ...overrides,
  };
}

function entry(model: string, priceIn = 0, priceOut = 0): ModelEntry {
  return { model, priceInPerM: priceIn, priceOutPerM: priceOut, contextWindow: 8192, supportsTools: true };
}

class FakeProvider implements Provider {
  calls = 0;
  constructor(
    readonly id: Provider['id'],
    readonly label: string,
    readonly paid: boolean,
    private readonly model: ModelEntry,
    private readonly behaviour: () => ProviderResponse | Error,
    private readonly configured = true,
  ) {}
  hasCredentials(): boolean {
    return this.configured;
  }
  entryFor(): ModelEntry | undefined {
    return this.model;
  }
  async complete(): Promise<ProviderResponse> {
    this.calls += 1;
    const result = this.behaviour();
    if (result instanceof Error) throw result;
    return result;
  }
}

const ok = (text: string): ProviderResponse => ({
  text,
  toolCalls: [],
  usage: { promptTokens: 1000, completionTokens: 500, totalTokens: 1500 },
  finishReason: 'stop',
});

describe('ModelGateway', () => {
  it('answers through the local provider and records one usage row', async () => {
    const sink = new InMemoryUsageSink();
    const local = new FakeProvider('llamacpp', 'local', false, entry('local-3b'), () => ok('مرحبا'));
    const gateway = new ModelGateway({ settings: settings(), sink, logger, providers: [local] });

    const answer = await gateway.chat({ messages: [{ role: 'user', content: 'hi' }], caller: 'test' });

    expect(answer.text).toBe('مرحبا');
    expect(answer.costUsd).toBe(0);
    expect(sink.entries).toHaveLength(1);
    expect(sink.entries[0]?.provider).toBe('llamacpp');
    expect(sink.entries[0]?.outcome).toBe('ok');
  });

  it('never tells the caller which provider answered', async () => {
    const sink = new InMemoryUsageSink();
    const local = new FakeProvider('llamacpp', 'local', false, entry('local-3b'), () => ok('x'));
    const gateway = new ModelGateway({ settings: settings(), sink, logger, providers: [local] });
    const answer = await gateway.chat({ messages: [], caller: 'test' });
    expect(Object.keys(answer)).not.toContain('provider');
  });

  it('falls through a provider with no key to one that has one', async () => {
    const sink = new InMemoryUsageSink();
    const noKey = new FakeProvider('groq', 'groq', true, entry('llama-3.1-8b-instant'), () => ok('wrong'), false);
    const local = new FakeProvider('llamacpp', 'local', false, entry('local-3b'), () => ok('right'));
    const gateway = new ModelGateway({
      settings: settings({ routing: ['groq', 'llamacpp'] }),
      sink,
      logger,
      providers: [noKey, local],
    });

    const answer = await gateway.chat({ messages: [], caller: 'test' });
    expect(answer.text).toBe('right');
    expect(noKey.calls).toBe(0);
  });

  it('refuses a paid provider while the daily budget is zero', async () => {
    const sink = new InMemoryUsageSink();
    const paid = new FakeProvider('openrouter', 'openrouter', true, entry('qwen/qwen-2.5-72b-instruct', 1, 1), () => ok('paid'));
    const gateway = new ModelGateway({
      settings: settings({ routing: ['openrouter'], budgetUsdPerDay: 0 }),
      sink,
      logger,
      providers: [paid],
    });

    await expect(gateway.chat({ messages: [], caller: 'test' })).rejects.toThrow(/No model answered/);
    expect(paid.calls).toBe(0);
  });

  it('stops spending once the daily budget is reached', async () => {
    const sink = new InMemoryUsageSink();
    const paid = new FakeProvider('openrouter', 'openrouter', true, entry('qwen/qwen-2.5-72b-instruct', 1000, 1000), () => ok('paid'));
    const gateway = new ModelGateway({
      settings: settings({ routing: ['openrouter'], budgetUsdPerDay: 0.0005 }),
      sink,
      logger,
      providers: [paid],
    });

    const first = await gateway.chat({ messages: [], caller: 'test' });
    expect(first.costUsd).toBeGreaterThan(0.0005);
    await expect(gateway.chat({ messages: [], caller: 'test' })).rejects.toThrow(/No model answered/);
    expect(paid.calls).toBe(1);
  });

  it('records the failure and tries the next provider', async () => {
    const sink = new InMemoryUsageSink();
    const broken = new FakeProvider('groq', 'groq', false, entry('llama-3.1-8b-instant'), () => new Error('502 upstream'));
    const local = new FakeProvider('llamacpp', 'local', false, entry('local-3b'), () => ok('fine'));
    const gateway = new ModelGateway({
      settings: settings({ routing: ['groq', 'llamacpp'] }),
      sink,
      logger,
      providers: [broken, local],
    });

    const answer = await gateway.chat({ messages: [], caller: 'test' });
    expect(answer.text).toBe('fine');
    expect(sink.entries.map((row) => row.outcome)).toEqual(['error', 'ok']);
  });

  it('throws with the attempt list when nothing answers', async () => {
    const sink = new InMemoryUsageSink();
    const gateway = new ModelGateway({ settings: settings({ routing: ['llamacpp'] }), sink, logger, providers: [] });
    await expect(gateway.chat({ messages: [], caller: 'test' })).rejects.toThrow(/unknown provider/);
  });
});

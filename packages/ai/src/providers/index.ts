import { CATALOG, PROVIDER_LABELS, withOverrides } from '../catalog';
import type { AiSettings } from '../config';
import type { Capability, Provider, ProviderId } from '../types';
import { OpenAiCompatibleProvider } from './openai-compatible';

const KEYED: ReadonlyArray<ProviderId> = ['huggingface', 'dashscope', 'nvidia', 'openrouter', 'groq', 'together'];

/**
 * Build the provider set from settings. A remote provider is still constructed
 * when its key is missing: `hasCredentials()` reports false, the gateway skips
 * it, and the status endpoint can tell the operator which variable to add.
 */
export function buildProviders(settings: AiSettings, fetchImpl?: typeof fetch): Provider[] {
  const catalog = withOverrides(CATALOG, settings.pricingJson);
  const local = settings.endpoints.find((endpoint) => endpoint.id === 'llamacpp');
  const providers: Provider[] = [];

  if (local) {
    const entries = { ...catalog.llamacpp };
    // The small model answers "fast"; it is a second llama.cpp process, not a
    // second vendor.
    const fast = entries.fast;
    if (fast) {
      entries.fast = { ...fast, baseUrl: settings.localSmallBaseUrl };
    }
    providers.push(
      new OpenAiCompatibleProvider({
        id: 'llamacpp',
        label: PROVIDER_LABELS.llamacpp,
        baseUrl: local.baseUrl,
        apiKey: undefined,
        paid: false,
        entries,
        requiresKey: false,
        ...(fetchImpl ? { fetchImpl } : {}),
      }),
    );
  }

  for (const id of KEYED) {
    const endpoint = settings.endpoints.find((candidate) => candidate.id === id);
    if (!endpoint) continue;
    providers.push(
      new OpenAiCompatibleProvider({
        id,
        label: PROVIDER_LABELS[id],
        baseUrl: endpoint.baseUrl,
        apiKey: endpoint.apiKey,
        paid: true,
        entries: { ...catalog[id] },
        requiresKey: true,
        ...(endpoint.extraHeaders ? { extraHeaders: endpoint.extraHeaders } : {}),
        ...(fetchImpl ? { fetchImpl } : {}),
      }),
    );
  }

  return providers;
}

export function capabilitiesOf(provider: Provider): Capability[] {
  const capabilities: Capability[] = ['fast', 'balanced', 'reasoning', 'local'];
  return capabilities.filter((capability) => provider.entryFor(capability) !== undefined);
}

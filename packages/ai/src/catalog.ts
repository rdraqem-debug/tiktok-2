import type { Capability, ModelEntry, ProviderId } from './types';

/**
 * The model catalog: one entry per provider per capability.
 *
 * Two honesty notes that belong in the code, not only in a doc:
 *  - The prices are published list prices as of December 2026, rounded, and they
 *    are estimates. Providers change them without asking. They feed a cost
 *    estimate in the usage row, never an invoice. Override any of them with
 *    AI_PRICING_JSON when a provider changes its sheet.
 *  - The local entries cost nothing and run on the CPU of this box. They are
 *    small instruct models: fine for classification, extraction, short answers
 *    and tool routing, not a substitute for a frontier model.
 */
const estimate = (model: string, priceInPerM: number, priceOutPerM: number, contextWindow: number): ModelEntry => ({
  model,
  priceInPerM,
  priceOutPerM,
  contextWindow,
  supportsTools: true,
});

export const CATALOG: Record<ProviderId, Partial<Record<Capability, ModelEntry>>> = {
  // llama.cpp on this box. No key, no cost, no network.
  llamacpp: {
    local: estimate('raqeem-local-3b', 0, 0, 8192),
    fast: estimate('raqeem-local-1.5b', 0, 0, 8192),
    balanced: estimate('raqeem-local-3b', 0, 0, 8192),
    reasoning: estimate('raqeem-local-3b', 0, 0, 8192),
  },
  huggingface: {
    fast: estimate('Qwen/Qwen2.5-7B-Instruct', 0.09, 0.09, 32768),
    balanced: estimate('Qwen/Qwen2.5-72B-Instruct', 0.6, 0.6, 32768),
  },
  dashscope: {
    fast: estimate('qwen-turbo', 0.05, 0.1, 131072),
    balanced: estimate('qwen-plus', 0.4, 1.2, 131072),
    reasoning: estimate('qwen-max', 1.6, 6.4, 32768),
  },
  nvidia: {
    fast: estimate('meta/llama-3.1-8b-instruct', 0.1, 0.1, 32768),
    balanced: estimate('meta/llama-3.3-70b-instruct', 0.5, 0.5, 32768),
  },
  openrouter: {
    fast: estimate('qwen/qwen-2.5-7b-instruct', 0.1, 0.2, 32768),
    balanced: estimate('qwen/qwen-2.5-72b-instruct', 0.35, 0.4, 32768),
    reasoning: estimate('deepseek/deepseek-chat', 0.28, 0.42, 65536),
  },
  groq: {
    fast: estimate('llama-3.1-8b-instant', 0.05, 0.08, 131072),
    balanced: estimate('llama-3.3-70b-versatile', 0.59, 0.79, 131072),
  },
  together: {
    fast: estimate('meta-llama/Llama-3.2-3B-Instruct-Turbo', 0.06, 0.06, 131072),
    balanced: estimate('Qwen/Qwen2.5-72B-Instruct-Turbo', 0.88, 0.88, 32768),
  },
};

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  llamacpp: 'llama.cpp (this box)',
  huggingface: 'Hugging Face Inference',
  dashscope: 'Alibaba DashScope (Qwen)',
  nvidia: 'NVIDIA NIM',
  openrouter: 'OpenRouter',
  groq: 'Groq',
  together: 'Together AI',
};

/** Merge AI_PRICING_JSON over the catalog, so a price change needs no deploy. */
export function withOverrides(
  base: Record<ProviderId, Partial<Record<Capability, ModelEntry>>>,
  overridesJson: string | undefined,
): Record<ProviderId, Partial<Record<Capability, ModelEntry>>> {
  if (!overridesJson) return base;
  let parsed: unknown;
  try {
    parsed = JSON.parse(overridesJson);
  } catch {
    return base;
  }
  if (typeof parsed !== 'object' || parsed === null) return base;
  const merged: Record<ProviderId, Partial<Record<Capability, ModelEntry>>> = { ...base };
  for (const [provider, capabilities] of Object.entries(parsed as Record<string, unknown>)) {
    if (!(provider in merged) || typeof capabilities !== 'object' || capabilities === null) continue;
    const current = { ...merged[provider as ProviderId] };
    for (const [capability, entry] of Object.entries(capabilities as Record<string, unknown>)) {
      const existing = current[capability as Capability];
      if (!existing || typeof entry !== 'object' || entry === null) continue;
      const patch = entry as Partial<ModelEntry>;
      current[capability as Capability] = {
        ...existing,
        ...patch,
        model: typeof patch.model === 'string' ? patch.model : existing.model,
      };
    }
    merged[provider as ProviderId] = current;
  }
  return merged;
}

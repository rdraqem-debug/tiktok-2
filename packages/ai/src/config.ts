import { z } from 'zod';
import { PROVIDER_IDS, type Capability, type ProviderId } from './types';

/**
 * Where the gateway gets its routing, its endpoints and its keys.
 *
 * The keys are never in this file or in the compose file: `applyVaultSecrets()`
 * runs before the config is built, so the values here arrive from Vault's
 * secret/raqeem path. The schema only names the variables.
 */
const csv = (value: string): string[] =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

export const aiEnvSchema = z.object({
  /** Priority order. The first provider that has a key and answers wins. */
  AI_ROUTING: z.string().default('llamacpp'),
  AI_LOCAL_BASE_URL: z.string().url().default('http://llama:8080/v1'),
  AI_LOCAL_SMALL_BASE_URL: z.string().url().default('http://llama-small:8081/v1'),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(45_000),
  AI_MAX_TOKENS: z.coerce.number().int().positive().default(1024),
  AI_TEMPERATURE: z.coerce.number().min(0).max(2).default(0.2),
  AI_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(2),
  /**
   * Hard ceiling on paid inference per day, in USD. Zero means no paid call is
   * allowed at all, whatever keys exist. Raise it deliberately.
   */
  AI_BUDGET_USD_PER_DAY: z.coerce.number().min(0).default(0),
  AI_PRICING_JSON: z.string().optional(),

  HF_TOKEN: z.string().optional(),
  DASHSCOPE_API_KEY: z.string().optional(),
  NVIDIA_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  TOGETHER_API_KEY: z.string().optional(),
});

export type AiEnv = z.infer<typeof aiEnvSchema>;

export interface ProviderEndpoint {
  id: ProviderId;
  baseUrl: string;
  apiKey: string | undefined;
  keyVariable: string | undefined;
  paid: boolean;
  extraHeaders?: Record<string, string>;
}

const REMOTE: Array<{
  id: ProviderId;
  baseUrl: string;
  keyVariable: keyof AiEnv;
  extraHeaders?: Record<string, string>;
}> = [
  { id: 'huggingface', baseUrl: 'https://router.huggingface.co/v1', keyVariable: 'HF_TOKEN' },
  {
    id: 'dashscope',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    keyVariable: 'DASHSCOPE_API_KEY',
  },
  { id: 'nvidia', baseUrl: 'https://integrate.api.nvidia.com/v1', keyVariable: 'NVIDIA_API_KEY' },
  {
    id: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyVariable: 'OPENROUTER_API_KEY',
    extraHeaders: { 'HTTP-Referer': 'https://tiktok.rdraqeem.com', 'X-Title': 'Raqeem' },
  },
  { id: 'groq', baseUrl: 'https://api.groq.com/openai/v1', keyVariable: 'GROQ_API_KEY' },
  { id: 'together', baseUrl: 'https://api.together.xyz/v1', keyVariable: 'TOGETHER_API_KEY' },
];

export interface AiSettings {
  routing: ProviderId[];
  timeoutMs: number;
  maxTokens: number;
  temperature: number;
  maxAttempts: number;
  budgetUsdPerDay: number;
  pricingJson: string | undefined;
  /** Second llama.cpp process, the small model that answers "fast". */
  localSmallBaseUrl: string;
  endpoints: ProviderEndpoint[];
  missingKeys: Array<{ provider: ProviderId; variable: string }>;
}

export function loadAiSettings(source: NodeJS.ProcessEnv = process.env): AiSettings {
  const parsed = aiEnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid AI configuration: ${issues}`);
  }
  const env = parsed.data;
  const requested = csv(env.AI_ROUTING).filter((id): id is ProviderId =>
    (PROVIDER_IDS as readonly string[]).includes(id),
  );
  const routing = requested.length > 0 ? requested : ['llamacpp' as ProviderId];

  const endpoints: ProviderEndpoint[] = [
    {
      id: 'llamacpp',
      baseUrl: env.AI_LOCAL_BASE_URL,
      apiKey: undefined,
      keyVariable: undefined,
      paid: false,
    },
  ];
  const missingKeys: Array<{ provider: ProviderId; variable: string }> = [];
  for (const remote of REMOTE) {
    const key = env[remote.keyVariable];
    const value = typeof key === 'string' && key.length > 0 ? key : undefined;
    if (!value) missingKeys.push({ provider: remote.id, variable: remote.keyVariable });
    endpoints.push({
      id: remote.id,
      baseUrl: remote.baseUrl,
      apiKey: value,
      keyVariable: remote.keyVariable,
      paid: true,
      ...(remote.extraHeaders ? { extraHeaders: remote.extraHeaders } : {}),
    });
  }

  return {
    routing,
    timeoutMs: env.AI_TIMEOUT_MS,
    maxTokens: env.AI_MAX_TOKENS,
    temperature: env.AI_TEMPERATURE,
    maxAttempts: env.AI_MAX_ATTEMPTS,
    budgetUsdPerDay: env.AI_BUDGET_USD_PER_DAY,
    pricingJson: env.AI_PRICING_JSON,
    localSmallBaseUrl: env.AI_LOCAL_SMALL_BASE_URL,
    endpoints,
    missingKeys,
  };
}

export const DEFAULT_CAPABILITY: Capability = 'balanced';

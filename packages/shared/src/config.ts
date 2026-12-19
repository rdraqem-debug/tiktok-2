import { z } from 'zod';

/**
 * Every process reads configuration through this schema, so a missing or
 * malformed value fails at boot with a readable message instead of at 3am.
 */
const booleanish = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .default(fallback ? 'true' : 'false')
    .transform((value) => value === 'true' || value === '1');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  API_PORT: z.coerce.number().int().positive().default(3000),
  API_PUBLIC_URL: z.string().url().default('http://localhost:3000'),

  DATABASE_URL: z.string().min(1).default('postgres://raqeem:raqeem@localhost:5432/raqeem'),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),

  /** keycloak in a real deployment, demo for the clickable demo tenant. */
  AUTH_MODE: z.enum(['keycloak', 'demo']).default('keycloak'),
  DEMO_EMAIL: z.string().default('demo@raqeem.sa'),
  /** sha256 hex of the demo password. Never the password itself. */
  DEMO_PASSWORD_HASH: z.string().default(''),
  SESSION_SECRET: z.string().min(16).default('dev-only-session-secret-change-me'),

  KEYCLOAK_ISSUER: z.string().url().default('http://localhost:8080/realms/raqeem'),
  KEYCLOAK_AUDIENCE: z.string().default('raqeem-api'),
  KEYCLOAK_CLIENT_ID: z.string().default('raqeem-api'),
  /**
   * Where to read the signing keys. The issuer is the public URL that appears in
   * the token; the keys are fetched over the compose network so the API does not
   * depend on hairpin access to its own public hostname.
   */
  KEYCLOAK_JWKS_URL: z.string().url().optional(),
  /** Server-side token endpoint, reachable from inside the compose network. */
  KEYCLOAK_TOKEN_URL: z
    .string()
    .url()
    .default('http://localhost:8080/realms/raqeem/protocol/openid-connect/token'),

  VAULT_ADDR: z.string().url().default('http://localhost:8200'),
  VAULT_TOKEN: z.string().default('dev-only-root-token'),
  VAULT_TRANSIT_KEY: z.string().default('raqeem-ad-accounts'),

  /** Read-only connection to the travel CRM's own database. Unset means the CRM pages say so. */
  CRM_DATABASE_URL: z.string().optional(),

  TIKTOK_API_BASE_URL: z.string().url().default('https://business-api.tiktok.com/open_api/v1.3'),
  TIKTOK_APP_ID: z.string().optional(),
  TIKTOK_APP_SECRET: z.string().optional(),
  /** Phase one runs against a sandbox app or not at all. Never commit a real token. */
  TIKTOK_ACCESS_TOKEN: z.string().optional(),
  TIKTOK_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),

  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),
  OTEL_SERVICE_NAME: z.string().default('raqeem'),
  OTEL_ENABLED: booleanish(false),

  /** Phase one guard rail, read by the API and the worker. Turning it off is a reviewed change. */
  PHASE_ONE_READ_ONLY: booleanish(true),
});

export type Env = z.infer<typeof envSchema>;

/**
 * In production the database URL must be supplied (it comes from Vault). Falling
 * back to the localhost default turns every query into a mystery failure.
 */
function assertProductionSecrets(env: Record<string, string | undefined>): void {
  if (env.NODE_ENV === 'production' && !env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required in production: it must come from Vault or the environment');
  }
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Env {
  assertProductionSecrets(source);
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid configuration: ${issues}`);
  }
  return parsed.data;
}

const SECRET_KEYS: ReadonlyArray<keyof Env> = [
  'TIKTOK_APP_SECRET',
  'TIKTOK_ACCESS_TOKEN',
  'VAULT_TOKEN',
  'SESSION_SECRET',
  'DEMO_PASSWORD_HASH',
];

/** Safe to log: every secret is replaced, never truncated to a prefix. */
export function redactedConfig(env: Env): Record<string, unknown> {
  const output: Record<string, unknown> = { ...env };
  for (const key of SECRET_KEYS) {
    if (output[key] !== undefined) {
      output[key] = '[redacted]';
    }
  }
  if (typeof env.DATABASE_URL === 'string') {
    output.DATABASE_URL = env.DATABASE_URL.replace(/\/\/([^:]+):([^@]+)@/, '//$1:[redacted]@');
  }
  return output;
}

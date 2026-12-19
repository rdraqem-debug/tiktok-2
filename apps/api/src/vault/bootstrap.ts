/**
 * Reads the application secrets from Vault before the config is built, so the
 * database password and the session secret are not in a plain .env on the box.
 * If Vault is unreachable the process keeps the environment it was started
 * with, which is what the CI and the local compose file rely on.
 */
import { readFileSync } from 'node:fs';

/** The root token is not in the environment: it lives in a root-only file on the host. */
function resolveToken(): string | undefined {
  if (process.env.VAULT_TOKEN) return process.env.VAULT_TOKEN;
  const file = process.env.VAULT_TOKEN_FILE;
  if (!file) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { root_token?: string };
    return parsed.root_token;
  } catch {
    return undefined;
  }
}

export async function applyVaultSecrets(): Promise<{ source: 'vault' | 'env'; keys: string[] }> {
  const addr = process.env.VAULT_ADDR;
  const token = resolveToken();
  if (!addr || !token) return { source: 'env', keys: [] };

  try {
    const response = await fetch(`${addr.replace(/\/$/, '')}/v1/secret/data/raqeem`, {
      headers: { 'X-Vault-Token': token },
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return { source: 'env', keys: [] };
    const body = (await response.json()) as { data?: { data?: Record<string, unknown> } };
    const secrets = body.data?.data ?? {};
    const applied: string[] = [];
    for (const [key, value] of Object.entries(secrets)) {
      if (typeof value !== 'string' || value.length === 0) continue;
      if (process.env[key]) continue;
      process.env[key] = value;
      applied.push(key);
    }
    return { source: applied.length > 0 ? 'vault' : 'env', keys: applied };
  } catch {
    return { source: 'env', keys: [] };
  }
}

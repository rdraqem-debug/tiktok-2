import { Inject, Injectable } from '@nestjs/common';
import { newId, UpstreamError, type Env, type Logger } from '@raqeem/shared';
import { APP_CONFIG, LOGGER } from '../common/tokens';

export interface EncryptedToken {
  ciphertext: string;
  keyVersion: string;
}

export interface TokenLease {
  readonly id: string;
  readonly expiresAt: number;
  /** Hands the plaintext to a callback. The lease never returns it to a caller. */
  use<T>(consumer: (token: string) => Promise<T>): Promise<T>;
}

/**
 * The token vault integration point.
 *
 * Rules this class enforces:
 *  - the plaintext token is never logged, never returned from an HTTP handler
 *    and never stored in Postgres; only Vault ciphertext is persisted;
 *  - access is lease-style: a caller gets a short-lived lease, uses the token
 *    inside a callback, and the lease expires on its own.
 */
@Injectable()
export class TokenVaultService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: Env,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  private async call(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const response = await fetch(`${this.config.VAULT_ADDR.replace(/\/$/, '')}/v1/${path}`, {
      method: 'POST',
      headers: {
        'X-Vault-Token': this.config.VAULT_TOKEN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new UpstreamError(`Vault request failed with HTTP ${response.status}`);
    }
    return (await response.json()) as Record<string, unknown>;
  }

  async encrypt(plaintext: string): Promise<EncryptedToken> {
    const data = await this.call(`transit/encrypt/${this.config.VAULT_TRANSIT_KEY}`, {
      plaintext: Buffer.from(plaintext, 'utf8').toString('base64'),
    });
    const payload = data.data as { ciphertext?: string; key_version?: number } | undefined;
    if (!payload?.ciphertext) throw new UpstreamError('Vault did not return a ciphertext');
    return { ciphertext: payload.ciphertext, keyVersion: `v${payload.key_version ?? 1}` };
  }

  async decrypt(ciphertext: string): Promise<string> {
    const data = await this.call(`transit/decrypt/${this.config.VAULT_TRANSIT_KEY}`, { ciphertext });
    const payload = data.data as { plaintext?: string } | undefined;
    if (!payload?.plaintext) throw new UpstreamError('Vault did not return a plaintext');
    return Buffer.from(payload.plaintext, 'base64').toString('utf8');
  }

  /** A lease is the only way application code is allowed to touch a token. */
  issueLease(ciphertext: string, ttlMs = 60_000): TokenLease {
    const expiresAt = Date.now() + ttlMs;
    const leaseId = newId('acct');
    return {
      id: leaseId,
      expiresAt,
      use: async <T>(consumer: (token: string) => Promise<T>): Promise<T> => {
        if (Date.now() > expiresAt) {
          throw new UpstreamError('Token lease expired');
        }
        const token = await this.decrypt(ciphertext);
        try {
          return await consumer(token);
        } finally {
          this.logger.debug({ leaseId }, 'token lease used');
        }
      },
    };
  }
}

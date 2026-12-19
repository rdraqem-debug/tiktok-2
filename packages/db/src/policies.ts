import { isNull } from 'drizzle-orm';
import type { Grant, GrantSource } from '@raqeem/shared';
import type { Database } from './client';
import { permissionGrants } from './schema';

/**
 * Loads the four-dimensional grants that the permission engine enforces.
 * Revoked rows are excluded here, so revocation is one UPDATE.
 */
export class DrizzleGrantSource implements GrantSource {
  constructor(private readonly db: Database) {}

  async listGrants(): Promise<Grant[]> {
    const rows = await this.db
      .select()
      .from(permissionGrants)
      .where(isNull(permissionGrants.revokedAt));
    return rows.map((row) => ({
      id: row.id,
      subject: row.subject,
      adAccount: row.adAccount,
      action: row.action,
      client: row.client,
      effect: row.effect,
    }));
  }
}

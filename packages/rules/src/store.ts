import { rules as rulesTable, type Database } from '@raqeem/db';
import { eq } from 'drizzle-orm';
import type { Condition, RuleAction, RuleDefinition } from './types';

/** Reads rule definitions from Postgres. Rules are rows, not a separate service. */
export class RuleStore {
  constructor(private readonly db: Database) {}

  async listEnabled(adAccountId: string): Promise<RuleDefinition[]> {
    const rows = await this.db
      .select()
      .from(rulesTable)
      .where(eq(rulesTable.enabled, true))
      .orderBy(rulesTable.priority);

    return rows
      .filter((row) => row.adAccountId === null || row.adAccountId === adAccountId)
      .map((row) => ({
        id: row.id,
        name: row.name,
        adAccountId: row.adAccountId,
        enabled: row.enabled,
        priority: row.priority,
        version: row.version,
        condition: row.condition as unknown as Condition,
        actions: row.actions as unknown as RuleAction[],
      }));
  }
}

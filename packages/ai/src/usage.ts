import type { Database } from '@raqeem/db';
import { aiCalls } from '@raqeem/db';
import { randomUUID } from 'node:crypto';
import { gte, sql } from 'drizzle-orm';
import type { CallRecord, UsageSink } from './types';

/** For tests and for a process that has no database (a one-off script). */
export class InMemoryUsageSink implements UsageSink {
  readonly entries: CallRecord[] = [];

  record(entry: CallRecord): void {
    this.entries.push(entry);
  }

  spentSince(since: Date): Promise<number> {
    const total = this.entries
      .filter((entry) => entry.at.getTime() >= since.getTime())
      .reduce((sum, entry) => sum + entry.costUsd, 0);
    return Promise.resolve(total);
  }
}

/**
 * The real sink: one row per attempt in `ai_calls`, so the spend in the budget
 * check is the same number an operator can read from the table.
 */
export function createDbUsageSink(database: Database): UsageSink {
  return {
    async record(entry: CallRecord): Promise<void> {
      await database.insert(aiCalls).values({
        id: `ai_${randomUUID()}`,
        at: entry.at,
        caller: entry.caller,
        capability: entry.capability,
        provider: entry.provider,
        model: entry.model,
        promptTokens: entry.promptTokens,
        completionTokens: entry.completionTokens,
        costUsd: entry.costUsd.toFixed(6),
        latencyMs: entry.latencyMs,
        outcome: entry.outcome,
        error: entry.error ?? null,
        metadata: entry.metadata ?? {},
      });
    },
    async spentSince(since: Date): Promise<number> {
      const rows = await database
        .select({ total: sql<string>`coalesce(sum(${aiCalls.costUsd}), 0)` })
        .from(aiCalls)
        .where(gte(aiCalls.at, since));
      return Number(rows[0]?.total ?? 0);
    },
  };
}

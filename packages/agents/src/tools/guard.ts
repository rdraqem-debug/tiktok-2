import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { ToolDeniedError, type ToolDefinition } from '../types';

/**
 * The argument guard.
 *
 * A small model will invent an account id, a campaign id or a budget, and a tool
 * that trusts it will happily read zeros or propose a change on the wrong thing.
 * So no tool receives its arguments raw. Before a tool runs, every argument is
 * checked against what the run already knows:
 *
 *  - an account argument must be the run's own account;
 *  - an entity id must exist inside that account (checked in the database, not
 *    against a pattern);
 *  - a money amount must be a finite positive number inside a sane ceiling;
 *  - a client surface must be one of the known ones.
 *
 * The check lives here, in the layer every tool goes through, so a new tool
 * cannot forget it and a model cannot route around it.
 */
const MAX_MONEY = 1_000_000;
const CLIENTS = new Set(['api', 'worker', 'agent']);

const ENTITY_TABLES: Record<string, string> = {
  campaign: 'campaigns',
  ad_group: 'ad_groups',
  ad: 'ads',
  audience: 'audiences',
};

function moneyKey(key: string): boolean {
  return /(budget|amount|spend|cost|price|balance)/i.test(key);
}

function entityKey(key: string): string | undefined {
  if (/campaignId$/.test(key)) return 'campaign';
  if (/adGroupId$/.test(key)) return 'ad_group';
  if (/adId$/.test(key)) return 'ad';
  if (/audienceId$/.test(key)) return 'audience';
  return undefined;
}

export async function assertArguments(
  tool: ToolDefinition,
  input: Record<string, unknown>,
  ctx: { db: Database; adAccountId: string | undefined },
): Promise<Record<string, unknown>> {
  const clean: Record<string, unknown> = { ...input };

  for (const [key, value] of Object.entries(input)) {
    if (key === 'adAccountId') {
      if (typeof value !== 'string' || value.length === 0) continue;
      if (ctx.adAccountId && value !== ctx.adAccountId) {
        throw new ToolDeniedError(
          `"${tool.name}" was given account "${value}" but this run is bound to "${ctx.adAccountId}"`,
        );
      }
      if (!ctx.adAccountId) {
        throw new ToolDeniedError(`"${tool.name}" was given an account but the run has none`);
      }
      continue;
    }

    if (key === 'client') {
      if (typeof value !== 'string' || !CLIENTS.has(value)) {
        throw new ToolDeniedError(`"${tool.name}" was given an unknown client surface: ${String(value)}`);
      }
      continue;
    }

    const entity = entityKey(key);
    if (entity) {
      if (typeof value !== 'string' || value.length === 0) {
        throw new ToolDeniedError(`"${tool.name}" was given an empty ${key}`);
      }
      if (!ctx.adAccountId) throw new ToolDeniedError(`"${tool.name}" needs an account to check ${key}`);
      const table = ENTITY_TABLES[entity];
      if (!table) throw new ToolDeniedError(`no table registered for ${entity}`);
      const rows = (await ctx.db.execute(
        sql`select 1 from ${sql.raw(table)} where id = ${value} and ad_account_id = ${ctx.adAccountId} limit 1`,
      )) as unknown as unknown[];
      if (rows.length === 0) {
        throw new ToolDeniedError(`"${tool.name}": ${key} "${value}" does not exist in account ${ctx.adAccountId}`);
      }
      continue;
    }

    if (moneyKey(key)) {
      const amount = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new ToolDeniedError(`"${tool.name}": ${key} must be a positive number, got ${String(value)}`);
      }
      if (amount > MAX_MONEY) {
        throw new ToolDeniedError(`"${tool.name}": ${key} ${amount} exceeds the ceiling of ${MAX_MONEY}`);
      }
      clean[key] = amount;
    }
  }

  return clean;
}

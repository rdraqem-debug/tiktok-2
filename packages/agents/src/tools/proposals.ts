import { sql } from 'drizzle-orm';
import type { ProposalInput, ToolDefinition } from '../types';

function stringArg(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`"${key}" must be a non-empty string`);
  }
  return value;
}

function numberArg(input: Record<string, unknown>, key: string): number {
  const value = input[key];
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`"${key}" must be a number`);
  return parsed;
}

type CoverageRow = { n: number | string | null; partial: boolean | null; mixed: boolean | null };

async function coverageOf(
  ctx: Parameters<ToolDefinition['run']>[1],
  adAccountId: string,
  campaignId: string | null,
): Promise<CoverageRow> {
  const rows = (await ctx.db.execute(
    campaignId === null
      ? sql`
          select count(*)::int as n,
                 bool_or(partial) as partial,
                 count(distinct day::text || source) > count(distinct day::text) as mixed
          from metric_daily_grain
          where ad_account_id = ${adAccountId}
            and day >= current_date - 7
        `
      : sql`
          select count(*)::int as n,
                 bool_or(partial) as partial,
                 count(distinct day::text || source) > count(distinct day::text) as mixed
          from metric_daily_grain
          where ad_account_id = ${adAccountId}
            and campaign_id = ${campaignId}
            and day >= current_date - 7
        `,
  )) as unknown as CoverageRow[];
  return rows[0] ?? { n: 0, partial: null, mixed: null };
}

/**
 * A proposal built on numbers that do not cover the whole scope it is about is a
 * proposal built on a guess. This is a hard refusal, not a warning the model can
 * talk itself out of: the tool throws and no change request is written.
 *
 * Fail closed in all three ways. Unknown coverage (no rows at all) refuses, not
 * only partial coverage, and a proposal about anything other than a single
 * campaign (the ad account, an ad group, anything else) refuses when any part of
 * that account's window is partial or mixed, because the account total is then
 * not a measured total either.
 */
export async function assertMeasuredCoverage(
  ctx: Parameters<ToolDefinition['run']>[1],
  adAccountId: string,
  targetType: string,
  targetId: string,
): Promise<void> {
  const campaignScoped = targetType === 'campaign' && targetId.length > 0;
  const row = await coverageOf(ctx, adAccountId, campaignScoped ? targetId : null);
  const scope = campaignScoped ? `campaign ${targetId}` : `ad account ${adAccountId}`;
  if (Number(row.n ?? 0) === 0) {
    throw new Error(
      `refused: no measured metrics exist for ${scope} in the last 7 days, so its coverage is unknown. Ask a human to import data first.`,
    );
  }
  if (row.partial === true || row.mixed === true) {
    throw new Error(
      campaignScoped
        ? "refused: this campaign's metrics come from partial or mixed coverage, so its numbers are not a measured campaign total. Ask a human to complete the import first."
        : "refused: this ad account's metrics include partial or mixed coverage, so a proposal for it is not built on measured totals. Ask a human to complete the import first.",
    );
  }
}

async function propose(
  ctx: Parameters<ToolDefinition['run']>[1],
  input: ProposalInput,
): Promise<{ changeRequestId: string }> {
  const targetId = typeof input.targetId === 'string' ? input.targetId : '';
  await assertMeasuredCoverage(ctx, input.adAccountId, input.targetType, targetId);
  return ctx.proposals.propose(input, `agent:${ctx.employee.id}`);
}

/**
 * The only tools that touch an ad account's money or delivery, and they touch
 * neither: each one writes a change request with the exact payload, the reason
 * and the expected impact, then returns the id. A human approves it, and the
 * approval executor is what acts. If nobody approves, nothing happens.
 */
export const proposeBudgetChangeTool: ToolDefinition = {
  name: 'propose.budget_change',
  description:
    'Propose a new daily budget for a campaign. This does not change the budget: it creates a change request that a human must approve.',
  parameters: {
    type: 'object',
    properties: {
      adAccountId: { type: 'string' },
      campaignId: { type: 'string' },
      currentBudget: { type: 'number' },
      newBudget: { type: 'number' },
      reason: { type: 'string' },
    },
    required: ['campaignId', 'newBudget', 'reason'],
  },
  effect: 'propose-write',
  async run(input, ctx) {
    const adAccountId =
      typeof input.adAccountId === 'string' && /^acct_[A-Za-z0-9_]+$/.test(input.adAccountId)
        ? input.adAccountId
        : ctx.adAccountId;
    if (!adAccountId) throw new Error('no ad account is bound to this run');
    const campaignId = stringArg(input, 'campaignId');
    const newBudget = numberArg(input, 'newBudget');
    const reason = stringArg(input, 'reason');
    const currentBudget = input.currentBudget === undefined ? undefined : numberArg(input, 'currentBudget');
    const { changeRequestId } = await propose(ctx, {
      adAccountId,
      action: 'campaign.budget.update',
      targetType: 'campaign',
      targetId: campaignId,
      payload: { campaignId, budget: newBudget },
      expectedImpact: {
        ...(currentBudget === undefined ? {} : { budgetFrom: currentBudget, budgetTo: newBudget }),
        raisedBy: ctx.employee.id,
      },
      reason,
    });
    return {
      summary: `change request ${changeRequestId} created for campaign ${campaignId}: budget -> ${newBudget}. It waits for approval; nothing has changed yet.`,
      data: { changeRequestId, status: 'pending' },
    };
  },
};

export const proposePauseTool: ToolDefinition = {
  name: 'propose.pause_campaign',
  description:
    'Propose pausing a campaign. This does not pause it: it creates a change request that a human must approve.',
  parameters: {
    type: 'object',
    properties: {
      adAccountId: { type: 'string' },
      campaignId: { type: 'string' },
      reason: { type: 'string' },
    },
    required: ['campaignId', 'reason'],
  },
  effect: 'propose-write',
  async run(input, ctx) {
    const adAccountId =
      typeof input.adAccountId === 'string' && /^acct_[A-Za-z0-9_]+$/.test(input.adAccountId)
        ? input.adAccountId
        : ctx.adAccountId;
    if (!adAccountId) throw new Error('no ad account is bound to this run');
    const campaignId = stringArg(input, 'campaignId');
    const reason = stringArg(input, 'reason');
    const { changeRequestId } = await propose(ctx, {
      adAccountId,
      action: 'campaign.status.update',
      targetType: 'campaign',
      targetId: campaignId,
      payload: { campaignId, status: 'DISABLE' },
      expectedImpact: { deliveryStops: true, raisedBy: ctx.employee.id },
      reason,
    });
    return {
      summary: `change request ${changeRequestId} created to pause campaign ${campaignId}. It waits for approval; the campaign is still running.`,
      data: { changeRequestId, status: 'pending' },
    };
  },
};

export const proposalTools: ToolDefinition[] = [proposeBudgetChangeTool, proposePauseTool];

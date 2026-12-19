import { sql } from 'drizzle-orm';
import type { ToolDefinition } from '../types';

type Row = Record<string, unknown>;

function rows(result: unknown): Row[] {
  return result as Row[];
}

/**
 * The account comes from the run, not from the model. A small model asked for
 * an "adAccountId" argument will happily invent one ("your_ad_account_id"), and
 * a read against a made-up id returns zeros that look like real numbers. So the
 * run's account wins; an argument is only honoured when it names a real account.
 */
function accountOf(input: Record<string, unknown>, ctx: { adAccountId: string | undefined }): string {
  const fromInput = input.adAccountId;
  if (typeof fromInput === 'string' && /^acct_[A-Za-z0-9_]+$/.test(fromInput)) return fromInput;
  if (ctx.adAccountId) return ctx.adAccountId;
  throw new Error('no ad account is bound to this run');
}

/**
 * Read tools. Every number comes from the same tables the pages read, so an
 * employee's brief and the dashboard cannot disagree.
 */
export const overviewTool: ToolDefinition = {
  name: 'read.account_overview',
  description:
    'Read the ad account snapshot: wallet balance, spend over the last 7 and 30 days, active campaigns, pending approvals.',
  parameters: { type: 'object', properties: {} },
  effect: 'read',
  async run(input, ctx) {
    const adAccountId = accountOf(input, ctx);
    const [wallet] = rows(
      await ctx.db.execute(sql`
        select balance::float as balance, currency from wallets where ad_account_id = ${adAccountId} limit 1
      `),
    );
    const [spend] = rows(
      await ctx.db.execute(sql`
        select coalesce(sum(case when captured_at >= now() - interval '7 days' then value end), 0)::float as spend7d,
               coalesce(sum(case when captured_at >= now() - interval '30 days' then value end), 0)::float as spend30d
        from metric_snapshots
        where ad_account_id = ${adAccountId} and metric = 'spend'
      `),
    );
    const [counts] = rows(
      await ctx.db.execute(sql`
        select
          (select count(*) from campaigns where ad_account_id = ${adAccountId} and status = 'ENABLE')::int as active_campaigns,
          (select count(*) from campaigns where ad_account_id = ${adAccountId})::int as campaigns,
          (select count(*) from change_requests where ad_account_id = ${adAccountId} and status = 'pending')::int as pending_approvals
      `),
    );
    const data = {
      adAccountId,
      balance: Number(wallet?.balance ?? 0),
      currency: String(wallet?.currency ?? 'SAR'),
      spend7d: Number(spend?.spend7d ?? 0),
      spend30d: Number(spend?.spend30d ?? 0),
      activeCampaigns: Number(counts?.active_campaigns ?? 0),
      campaigns: Number(counts?.campaigns ?? 0),
      pendingApprovals: Number(counts?.pending_approvals ?? 0),
    };
    return {
      summary: `balance ${data.balance} ${data.currency}, spend 7d ${data.spend7d.toFixed(2)}, ${data.activeCampaigns}/${data.campaigns} campaigns active, ${data.pendingApprovals} pending approvals`,
      data,
    };
  },
};

export const campaignsTool: ToolDefinition = {
  name: 'read.campaigns',
  description: 'List the campaigns of an ad account with their last 7 days of spend, impressions, clicks and conversions.',
  parameters: {
    type: 'object',
    properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } },
  },
  effect: 'read',
  async run(input, ctx) {
    const adAccountId = accountOf(input, ctx);
    const limit = typeof input.limit === 'number' ? Math.min(Math.max(input.limit, 1), 50) : 20;
    const result = rows(
      await ctx.db.execute(sql`
        select c.id, c.name, c.status, coalesce(c.budget, 0)::float as budget,
               coalesce(sum(case when m.metric = 'spend' then m.value end), 0)::float as spend,
               coalesce(sum(case when m.metric = 'impressions' then m.value end), 0)::float as impressions,
               coalesce(sum(case when m.metric = 'clicks' then m.value end), 0)::float as clicks,
               coalesce(sum(case when m.metric = 'conversions' then m.value end), 0)::float as conversions
        from campaigns c
        left join metric_snapshots m
          on m.ad_account_id = c.ad_account_id and m.entity_id = c.id and m.captured_at >= now() - interval '7 days'
        where c.ad_account_id = ${adAccountId}
        group by c.id, c.name, c.status, c.budget
        order by spend desc
        limit ${limit}
      `),
    );
    const campaigns = result.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      status: String(row.status),
      budget: Number(row.budget ?? 0),
      spend7d: Number(row.spend ?? 0),
      impressions: Number(row.impressions ?? 0),
      clicks: Number(row.clicks ?? 0),
      conversions: Number(row.conversions ?? 0),
    }));
    return {
      summary: campaigns
        .map(
          (campaign) =>
            `id=${campaign.id} "${campaign.name}" (${campaign.status}) budget ${campaign.budget}: ${campaign.spend7d.toFixed(2)} spent in 7d`,
        )
        .join('; '),
      data: { campaigns },
    };
  },
};

export const pendingApprovalsTool: ToolDefinition = {
  name: 'read.pending_approvals',
  description: 'List the change requests waiting for a human decision, newest first.',
  parameters: { type: 'object', properties: {} },
  effect: 'read',
  async run(input, ctx) {
    const adAccountId = accountOf(input, ctx);
    const result = rows(
      await ctx.db.execute(sql`
        select id, action, target_type, target_id, reason, source, requested_by, requested_at
        from change_requests
        where ad_account_id = ${adAccountId} and status = 'pending'
        order by requested_at desc
        limit 20
      `),
    );
    const pending = result.map((row) => ({
      id: String(row.id),
      action: String(row.action),
      target: `${String(row.target_type)}:${String(row.target_id ?? '-')}`,
      reason: String(row.reason),
      source: String(row.source),
      requestedBy: String(row.requested_by),
    }));
    return {
      summary:
        pending.length === 0
          ? 'no change request is waiting'
          : pending.map((row) => `${row.action} on ${row.target} (${row.source})`).join('; '),
      data: { pending },
    };
  },
};

export const alertsTool: ToolDefinition = {
  name: 'read.alerts',
  description: 'Read the open alerts of an ad account: low balance, budget pace, delivery problems.',
  parameters: { type: 'object', properties: {} },
  effect: 'read',
  async run(input, ctx) {
    const adAccountId = accountOf(input, ctx);
    const result = rows(
      await ctx.db.execute(sql`
        select id, kind, severity, title, body, created_at
        from alerts
        where ad_account_id = ${adAccountId} and acknowledged = false
        order by created_at desc
        limit 20
      `),
    );
    const alerts = result.map((row) => ({
      id: String(row.id),
      kind: String(row.kind),
      severity: String(row.severity),
      title: String(row.title),
      body: String(row.body),
    }));
    return {
      summary: alerts.length === 0 ? 'no open alert' : alerts.map((alert) => `${alert.severity}: ${alert.title}`).join('; '),
      data: { alerts },
    };
  },
};

export const readTools: ToolDefinition[] = [overviewTool, campaignsTool, pendingApprovalsTool, alertsTool];

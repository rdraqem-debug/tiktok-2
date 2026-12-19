import {
  changeRequestEvents,
  changeRequests,
  type Database,
} from '@raqeem/db';
import { runRules, RuleStore } from '@raqeem/rules';
import { newId, type Logger } from '@raqeem/shared';
import { sql } from 'drizzle-orm';

export interface RulesEvaluatorDeps {
  db: Database;
  logger: Logger;
}

interface CampaignContext {
  id: string;
  name: string;
  status: string;
  budget: number;
  spend: number;
  ctr: number;
  cpa: number;
}

/**
 * Turns the rule table into behaviour: it reads the account's campaigns and the
 * last seven days of metrics from our own tables, evaluates every enabled rule,
 * and writes the proposals into the approval queue with source `rule`.
 *
 * It needs no TikTok token, because the metrics it judges are already stored.
 */
/**
 * True when the campaign's counters do not describe the whole campaign: some
 * metrics come from a subset of its ad groups, or from two different grains.
 */
export function isIncompleteCoverage(row: Record<string, unknown>): boolean {
  return row.partial_coverage === true || row.mixed_coverage === true;
}

export class RulesEvaluator {
  private readonly store: RuleStore;

  constructor(private readonly deps: RulesEvaluatorDeps) {
    this.store = new RuleStore(deps.db);
  }

  async evaluate(adAccountId: string): Promise<{ evaluated: number; proposed: number }> {
    const { db, logger } = this.deps;

    const rows = (await db.execute(sql`
      select c.id,
             c.name,
             c.status,
             coalesce(c.budget, 0)::float as budget,
             coalesce(sum(case when m.metric = 'spend' then m.value end), 0)::float as spend,
             coalesce(sum(case when m.metric = 'impressions' then m.value end), 0)::float as impressions,
             coalesce(sum(case when m.metric = 'clicks' then m.value end), 0)::float as clicks,
             coalesce(sum(case when m.metric = 'conversions' then m.value end), 0)::float as conversions,
             bool_or(m.partial) as partial_coverage,
             count(distinct m.source) > 1 as mixed_coverage
      from campaigns c
      left join metric_daily_grain m
        on m.ad_account_id = c.ad_account_id
       and m.campaign_id = c.id
       and m.day >= current_date - 7
      where c.ad_account_id = ${adAccountId}
      group by c.id, c.name, c.status, c.budget
    `)) as unknown as Array<Record<string, unknown>>;

    // A campaign whose numbers rest on a partial group slice, or mix two
    // sources, is not a measured campaign total. Rules must not turn it into a
    // proposal, so it is left out of the evaluation and counted in the log.
    const evaluable = rows.filter((row) => !isIncompleteCoverage(row));
    const skipped = rows.length - evaluable.length;
    if (skipped > 0) {
      logger.info({ adAccountId, skipped }, 'campaigns skipped: incomplete metric coverage');
    }

    const campaigns: CampaignContext[] = evaluable.map((row) => {
      const impressions = Number(row.impressions ?? 0);
      const clicks = Number(row.clicks ?? 0);
      const spend = Number(row.spend ?? 0);
      const conversions = Number(row.conversions ?? 0);
      return {
        id: String(row.id),
        name: String(row.name),
        status: String(row.status),
        budget: Number(row.budget ?? 0),
        spend,
        ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
        cpa: conversions > 0 ? spend / conversions : 0,
      };
    });

    const rules = await this.store.listEnabled(adAccountId);
    const day = new Date().toISOString().slice(0, 10);
    let proposed = 0;

    for (const campaign of campaigns) {
      const proposals = runRules(rules, { campaign }, adAccountId);
      for (const proposal of proposals) {
        const idempotencyKey = `${proposal.ruleId}:v${proposal.ruleVersion}:${proposal.targetId}:${day}`;
        const existing = await db.execute(sql`
          select 1 from change_requests where idempotency_key = ${idempotencyKey} limit 1
        `);
        if ((existing as unknown as unknown[]).length > 0) continue;

        const id = newId('cr');
        await db.insert(changeRequests).values({
          id,
          adAccountId,
          action: proposal.action,
          targetType: proposal.targetType,
          targetId: proposal.targetId,
          payload: proposal.payload,
          expectedImpact: proposal.expectedImpact,
          reason: proposal.reason,
          source: 'rule',
          sourceRef: `${proposal.ruleId}@v${proposal.ruleVersion}`,
          status: 'pending',
          requestedBy: `rule:${proposal.ruleId}`,
          idempotencyKey,
        });
        await db.insert(changeRequestEvents).values({
          id: newId('cr'),
          changeRequestId: id,
          actor: `rule:${proposal.ruleId}`,
          event: 'created',
          toStatus: 'pending',
          note: `raised by ${proposal.ruleId} v${proposal.ruleVersion}`,
        });
        proposed += 1;
      }
    }

    logger.info({ adAccountId, evaluated: campaigns.length, proposed }, 'rules evaluated');
    return { evaluated: campaigns.length, proposed };
  }
}

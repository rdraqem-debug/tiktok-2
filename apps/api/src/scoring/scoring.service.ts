import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { type Logger } from '@raqeem/shared';
import { DB, LOGGER } from '../common/tokens';

type Row = Record<string, unknown>;
function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}
function eventId(): string {
  return `lse_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * The score is a sum of named events, each a row, unique on contact + rule +
 * source so a replayed webhook cannot double count. An event that does not count
 * still gets a row with its reason, so an operator can tell "not scored yet"
 * from "scored nothing, and here is why".
 */
@Injectable()
export class ScoringService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async rules(adAccountId: string) {
    const list = rows(
      await this.database.execute(sql`
        select id, code, label_ar, points, window_days, cap_per_window, active
          from lead_score_rules where ad_account_id = ${adAccountId}
         order by points desc, code
      `),
    );
    return list.map((row) => ({
      id: String(row.id),
      code: String(row.code),
      label: String(row.label_ar),
      points: Number(row.points),
      windowDays: Number(row.window_days),
      capPerWindow: row.cap_per_window === null || row.cap_per_window === undefined ? null : Number(row.cap_per_window),
      active: Boolean(row.active),
    }));
  }

  async setRule(adAccountId: string, code: string, input: { points?: number; active?: boolean }, actor: string) {
    const updated = rows(
      await this.database.execute(sql`
        update lead_score_rules
           set points = coalesce(${input.points ?? null}, points),
               active = coalesce(${input.active ?? null}, active),
               updated_at = now()
         where ad_account_id = ${adAccountId} and code = ${code}
        returning id, code, label_ar, points, active
      `),
    )[0];
    if (!updated) return null;
    this.logger.info({ code, actor, points: updated.points, active: updated.active }, 'lead score rule updated');
    return { code: String(updated.code), label: String(updated.label_ar), points: Number(updated.points), active: Boolean(updated.active) };
  }

  /**
   * Record one event. Inactive or unknown rules write a row that says so; a
   * replay writes nothing new and says it was a replay.
   */
  async record(
    adAccountId: string,
    input: { contactKey: string; ruleCode: string; sourceKind: string; sourceId?: string | null; occurredAt?: string | null },
  ) {
    const rule = rows(
      await this.database.execute(sql`
        select code, points, active from lead_score_rules
         where ad_account_id = ${adAccountId} and code = ${input.ruleCode} limit 1
      `),
    )[0];
    const occurredAt = input.occurredAt ?? new Date().toISOString();
    const sourceId = input.sourceId ?? null;

    if (!rule || !rule.active) {
      const reason = rule ? 'قاعدة موقوفة' : 'قاعدة غير معروفة';
      await this.database.execute(sql`
        insert into lead_score_events (id, ad_account_id, contact_key, rule_code, points, source_kind, source_id, occurred_at, counted, reason)
        values (${eventId()}, ${adAccountId}, ${input.contactKey}, ${input.ruleCode}, 0, ${input.sourceKind}, ${sourceId}, ${occurredAt}::timestamptz, false, ${reason})
        on conflict (ad_account_id, contact_key, rule_code, source_kind, source_id) do nothing
      `);
      return { counted: false, reason, points: 0 };
    }

    const inserted = rows(
      await this.database.execute(sql`
        insert into lead_score_events (id, ad_account_id, contact_key, rule_code, points, source_kind, source_id, occurred_at, counted, reason)
        values (${eventId()}, ${adAccountId}, ${input.contactKey}, ${input.ruleCode}, ${Number(rule.points)}, ${input.sourceKind}, ${sourceId}, ${occurredAt}::timestamptz, true, null)
        on conflict (ad_account_id, contact_key, rule_code, source_kind, source_id) do nothing
        returning id
      `),
    );
    if (inserted.length === 0) return { counted: false, reason: 'مكرر: نفس الحدث وصل قبل كذا', points: 0 };
    return { counted: true, reason: null, points: Number(rule.points) };
  }

  /** Recompute from the events that count, one statement, so the total is never a guess. */
  async recompute(adAccountId: string, contactKey?: string) {
    const scope = contactKey ? sql`and contact_key = ${contactKey}` : sql``;
    await this.database.execute(sql`
      insert into lead_scores (ad_account_id, contact_key, score, band, contributors, computed_at)
      select ${adAccountId}, contact_key, coalesce(sum(points), 0)::int,
             case when coalesce(sum(points), 0) >= 60 then 'hot'
                  when coalesce(sum(points), 0) >= 25 then 'warm'
                  else 'cold' end,
             jsonb_agg(jsonb_build_object('rule', rule_code, 'points', points, 'source', source_kind) order by occurred_at desc),
             now()
        from lead_score_events
       where ad_account_id = ${adAccountId} and counted ${scope}
       group by contact_key
      on conflict (ad_account_id, contact_key) do update
        set score = excluded.score, band = excluded.band,
            contributors = excluded.contributors, computed_at = now()
    `);
    const total = rows(
      await this.database.execute(sql`select count(*)::int as n from lead_scores where ad_account_id = ${adAccountId}`),
    )[0];
    return { scored: Number(total?.n ?? 0) };
  }

  async panel(adAccountId: string, contactKey: string) {
    const score = rows(
      await this.database.execute(sql`
        select score, band, computed_at from lead_scores
         where ad_account_id = ${adAccountId} and contact_key = ${contactKey} limit 1
      `),
    )[0];
    const counted = rows(
      await this.database.execute(sql`
        select rule_code, points, source_kind, occurred_at from lead_score_events
         where ad_account_id = ${adAccountId} and contact_key = ${contactKey} and counted
         order by occurred_at desc limit 50
      `),
    );
    const notCounted = rows(
      await this.database.execute(sql`
        select rule_code, reason, source_kind, occurred_at from lead_score_events
         where ad_account_id = ${adAccountId} and contact_key = ${contactKey} and not counted
         order by occurred_at desc limit 50
      `),
    );
    return {
      contactKey,
      score: score ? Number(score.score) : null,
      band: score ? String(score.band) : 'غير معروف',
      computedAt: score ? new Date(String(score.computed_at)).toISOString() : null,
      counted: counted.map((row) => ({ rule: String(row.rule_code), points: Number(row.points), source: String(row.source_kind), at: new Date(String(row.occurred_at)).toISOString() })),
      notCounted: notCounted.map((row) => ({ rule: String(row.rule_code), reason: row.reason ? String(row.reason) : 'غير معروف', source: String(row.source_kind), at: new Date(String(row.occurred_at)).toISOString() })),
    };
  }
}

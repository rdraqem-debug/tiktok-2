import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  adGroups,
  ads,
  alerts,
  auditEvents,
  audiences,
  campaigns,
  changeRequests,
  coupons,
  emailCampaigns,
  permissionGrants,
  rules,
  wallets,
  walletTransactions,
  type Database,
} from '@raqeem/db';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { newId } from '@raqeem/shared';
import { DB } from '../common/tokens';

type Row = Record<string, unknown>;

export interface DateRange {
  from: string;
  to: string;
}

/** One ad group's or one ad's numbers for the selected range. */
export interface EntityPerformance {
  id: string;
  /** False when nothing was ever recorded at this level, so a zero is not a measurement. */
  hasData: boolean;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number | null;
  cpc: number | null;
  costPerResult: number | null;
}

/** What the spend bought, for one campaign, ad group or ad. */
export interface AcquisitionFigures {
  leads: number;
  bookings: number;
  revenue: number;
  /** Null when no spend was reported for this entity in the range. */
  spend: number | null;
  costPerLead: number | null;
  costPerLeadNote: string | null;
  costPerBooking: number | null;
  costPerBookingNote: string | null;
}

export interface AcquisitionTable {
  for(level: 'campaign' | 'ad_group' | 'ad', id: string, spend: number | null): AcquisitionFigures;
}

function toRows(result: unknown): Row[] {
  return result as Row[];
}

/**
 * Every page reads through here. Numbers come from metric_daily_grain, the view
 * that applies the campaign-over-ad-group precedence once per campaign, day and
 * metric, so a table holding both grains cannot be counted twice. A ratio is
 * only computed where the counters behind it cover the same population.
 */
@Injectable()
export class ReportingService {
  constructor(@Inject(DB) private readonly database: Database) {}

  private spendSeries(adAccountId: string, days: number): Promise<Row[]> {
    return this.database
      .execute(sql`
        select to_char(day, 'YYYY-MM-DD') as day,
               sum(value)::float as spend
        from metric_daily_grain
        where ad_account_id = ${adAccountId}
          and metric = 'spend'
          and day >= (current_date - (${days} || ' days')::interval)
        group by 1
        order by 1
      `)
      .then(toRows);
  }

  /**
   * Campaigns whose numbers mix sources or rest on a partial group slice. Their
   * derived ratios are withheld: dividing full-campaign spend by clicks from
   * part of its groups is not a cost per click.
   */
  private async unsafeCampaigns(adAccountId: string, from: string, to: string): Promise<Set<string>> {
    const rows = await this.database
      .execute(sql`
        select campaign_id,
               bool_or(partial) as partial,
               count(distinct source) > 1 as mixed
        from metric_daily_grain
        where ad_account_id = ${adAccountId}
          and day >= ${from}::date
          and day <= ${to}::date
        group by 1
      `)
      .then(toRows);
    return new Set(
      rows
        .filter((row) => row.partial === true || row.mixed === true)
        .map((row) => String(row.campaign_id)),
    );
  }

  private metricsByEntity(adAccountId: string, from: string, to: string): Promise<Row[]> {
    return this.database
      .execute(sql`
        select campaign_id as entity_id, metric, sum(value)::float as value
        from metric_daily_grain
        where ad_account_id = ${adAccountId}
          and day >= ${from}::date
          and day <= ${to}::date
        group by 1, 2
      `)
      .then(toRows);
  }

  private pivot(rows: Row[]): Map<string, Record<string, number>> {
    const out = new Map<string, Record<string, number>>();
    for (const row of rows) {
      const id = String(row.entity_id);
      const bucket = out.get(id) ?? {};
      bucket[String(row.metric)] = Number(row.value ?? 0);
      out.set(id, bucket);
    }
    return out;
  }

  /**
   * Where a page's numbers come from, so the UI can label them instead of
   * presenting seeded fixtures as the account's real performance.
   *
   * demo:      no live credential and the account still holds seeded metric rows
   *            (the seed writes metrics without a source dimension).
   * seeded*:   how many metric rows carry no source, i.e. came from the seed.
   * connected: a live credential row exists for this account.
   */
  async provenance(adAccountId: string) {
    const rows = await this.database
      .execute(sql`
        select
          (select count(*)::int from metric_snapshots m
             where m.ad_account_id = ${adAccountId} and (m.dimensions->>'source') is null) as seeded_metrics,
          -- The banner is about TikTok ad numbers. A mock or another platform's
          -- sync must never move it, so only TikTok rows and the seeded ones count.
          (select count(*)::int from metric_snapshots m
             where m.ad_account_id = ${adAccountId}
               and (m.dimensions->>'platform' is null or m.dimensions->>'platform' = 'tiktok')) as total_metrics,
          (select count(*)::int from ad_account_credentials c
             where c.ad_account_id = ${adAccountId} and c.revoked = false) as credentials,
          (select count(*)::int from import_batches b
             where b.ad_account_id = ${adAccountId}) as import_batches
      `)
      .then(toRows);
    const row = rows[0] ?? {};
    const seededMetrics = Number(row.seeded_metrics ?? 0);
    const totalMetrics = Number(row.total_metrics ?? 0);
    const credentials = Number(row.credentials ?? 0);
    const importBatches = Number(row.import_batches ?? 0);
    const demo = credentials === 0 && seededMetrics > 0;
    return {
      adAccountId,
      demo,
      seededMetrics,
      totalMetrics,
      importedBatches: importBatches,
      connected: credentials > 0,
      // what a page may honestly claim about its figures
      figuresFrom: demo
        ? ('seed' as const)
        : seededMetrics > 0
          ? ('mixed' as const)
          : importBatches > 0
            ? ('import' as const)
            : ('live' as const),
    };
  }

  async overview(adAccountId: string) {
    const [wallet] = await this.database
      .select()
      .from(wallets)
      .where(eq(wallets.adAccountId, adAccountId))
      .limit(1);

    const series = await this.spendSeries(adAccountId, 30);
    const last7 = series.slice(-7).reduce((sum, row) => sum + Number(row.spend ?? 0), 0);
    const last30 = series.reduce((sum, row) => sum + Number(row.spend ?? 0), 0);

    const campaignRows = await this.database
      .select({ id: campaigns.id, status: campaigns.status })
      .from(campaigns)
      .where(eq(campaigns.adAccountId, adAccountId));

    const pending = await this.database
      .select({ count: sql<number>`count(*)::int` })
      .from(changeRequests)
      .where(and(eq(changeRequests.adAccountId, adAccountId), eq(changeRequests.status, 'pending')));

    const openAlerts = await this.database
      .select()
      .from(alerts)
      .where(and(eq(alerts.adAccountId, adAccountId), eq(alerts.acknowledged, false)))
      .orderBy(desc(alerts.createdAt))
      .limit(5);

    return {
      wallet: wallet ?? null,
      spend7d: Number(last7.toFixed(2)),
      spend30d: Number(last30.toFixed(2)),
      dailyAverage: Number((last30 / Math.max(series.length, 1)).toFixed(2)),
      series: series.map((row) => ({ day: String(row.day), spend: Number(row.spend ?? 0) })),
      campaigns: {
        total: campaignRows.length,
        active: campaignRows.filter((row) => row.status === 'ENABLE').length,
      },
      pendingApprovals: Number(pending[0]?.count ?? 0),
      alerts: openAlerts,
    };
  }

  async listCampaigns(adAccountId: string, range: DateRange) {
    const [rows, metricRows, unsafe, acquisition] = await Promise.all([
      this.database
        .select()
        .from(campaigns)
        .where(eq(campaigns.adAccountId, adAccountId))
        .orderBy(asc(campaigns.name)),
      this.metricsByEntity(adAccountId, range.from, range.to),
      this.unsafeCampaigns(adAccountId, range.from, range.to),
      this.acquisition(adAccountId, range),
    ]);
    const metrics = this.pivot(metricRows);
    return rows.map((campaign) => {
      const m = metrics.get(campaign.id) ?? {};
      const spend = Number(m.spend ?? 0);
      // No spend row at all is unmeasured, not zero: a cost per lead built on
      // it would be a fabricated zero.
      const spendMeasured = m.spend !== undefined;
      const impressions = Number(m.impressions ?? 0);
      const clicks = Number(m.clicks ?? 0);
      const conversions = Number(m.conversions ?? 0);
      const ratiosAllowed = !unsafe.has(campaign.id);
      return {
        ...campaign,
        metrics: {
          spend,
          impressions,
          clicks,
          conversions,
          // Null, not zero: a ratio across mismatched coverage is undefined.
          ctr: ratiosAllowed && impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : null,
          cpc: ratiosAllowed && clicks > 0 ? Number((spend / clicks).toFixed(2)) : null,
          cpa: ratiosAllowed && conversions > 0 ? Number((spend / conversions).toFixed(2)) : null,
        },
        // What the spend bought: last-touch leads and confirmed bookings, with
        // a null cost and its reason when the denominator is zero.
        acquisition: acquisition.for('campaign', campaign.id, spendMeasured ? spend : null),
      };
    });
  }

  async campaignDetail(adAccountId: string, campaignId: string, range: DateRange) {
    const [campaign] = await this.database
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.adAccountId, adAccountId)))
      .limit(1);
    if (!campaign) return null;

    const groups = await this.database.select().from(adGroups).where(eq(adGroups.campaignId, campaignId));
    const adsRows = await this.database.select().from(ads).where(eq(ads.adAccountId, adAccountId));
    const groupIds = new Set(groups.map((group) => group.id));

    const series = await this.database
      .execute(sql`
        select to_char(day, 'YYYY-MM-DD') as day,
               metric,
               sum(value)::float as value
        from metric_daily_grain
        where ad_account_id = ${adAccountId}
          and campaign_id = ${campaignId}
          and day >= ${range.from}::date
          and day <= ${range.to}::date
        group by 1, 2
        order by 1
      `)
      .then(toRows);

    const byDay = new Map<string, Record<string, number>>();
    for (const row of series) {
      const day = String(row.day);
      const bucket = byDay.get(day) ?? {};
      bucket[String(row.metric)] = Number(row.value ?? 0);
      byDay.set(day, bucket);
    }

    const campaignAds = adsRows.filter((ad) => groupIds.has(ad.adGroupId));
    const performance = await this.entityPerformance(
      adAccountId,
      groups.map((group) => group.id),
      campaignAds.map((ad) => ad.id),
      range,
    );

    const acquisition = await this.acquisition(adAccountId, range);
    const spendMeasured = [...byDay.values()].some((bucket) => bucket.spend !== undefined);
    const campaignSpend = spendMeasured
      ? [...byDay.values()].reduce((sum, bucket) => sum + Number(bucket.spend ?? 0), 0)
      : null;

    return {
      campaign,
      adGroups: groups,
      ads: campaignAds,
      series: [...byDay.entries()].map(([day, metrics]) => ({ day, ...metrics })),
      performance: {
        groups: performance.groups.map((group) => ({
          ...group,
          acquisition: acquisition.for('ad_group', group.id, group.hasData ? group.spend : null),
        })),
        ads: performance.ads.map((ad) => ({
          ...ad,
          acquisition: acquisition.for('ad', ad.id, ad.hasData ? ad.spend : null),
        })),
      },
      acquisition: acquisition.for('campaign', campaignId, campaignSpend),
    };
  }


  /**
   * What the money bought, per entity.
   *
   * Leads are distinct contacts whose last-touch attribution sits on that
   * entity inside the range, so a customer who clicked twice is one lead and
   * first touch is never mixed in. Bookings are the confirmed, non-archived
   * bookings that carry the entity, stamped when they were made. A figure whose
   * denominator is zero is null with its reason, never a zero.
   */
  async acquisition(adAccountId: string, range: DateRange): Promise<AcquisitionTable> {
    const [leadRows, bookingRows] = await Promise.all([
      this.database
        .execute(sql`
          select 'campaign' as level, campaign_id as id, count(distinct contact_key)::int as leads
            from inbox_lead_attribution
           where ad_account_id = ${adAccountId} and last_touch = true
             and captured_at >= ${range.from}::date and captured_at < (${range.to}::date + 1)
             and campaign_id is not null
           group by 1, 2
          union all
          select 'ad_group' as level, ad_group_id as id, count(distinct contact_key)::int as leads
            from inbox_lead_attribution
           where ad_account_id = ${adAccountId} and last_touch = true
             and captured_at >= ${range.from}::date and captured_at < (${range.to}::date + 1)
             and ad_group_id is not null
           group by 1, 2
          union all
          select 'ad' as level, ad_id as id, count(distinct contact_key)::int as leads
            from inbox_lead_attribution
           where ad_account_id = ${adAccountId} and last_touch = true
             and captured_at >= ${range.from}::date and captured_at < (${range.to}::date + 1)
             and ad_id is not null
           group by 1, 2
        `)
        .then(toRows),
      this.database
        .execute(sql`
          select 'campaign' as level, campaign_id as id, count(*)::int as bookings, coalesce(sum(total), 0)::float as revenue
            from bookings
           where ad_account_id = ${adAccountId} and status = 'confirmed' and archived_at is null
             and created_at >= ${range.from}::date and created_at < (${range.to}::date + 1)
             and campaign_id is not null
           group by 1, 2
          union all
          select 'ad_group' as level, ad_group_id as id, count(*)::int as bookings, coalesce(sum(total), 0)::float as revenue
            from bookings
           where ad_account_id = ${adAccountId} and status = 'confirmed' and archived_at is null
             and created_at >= ${range.from}::date and created_at < (${range.to}::date + 1)
             and ad_group_id is not null
           group by 1, 2
          union all
          select 'ad' as level, ad_id as id, count(*)::int as bookings, coalesce(sum(total), 0)::float as revenue
            from bookings
           where ad_account_id = ${adAccountId} and status = 'confirmed' and archived_at is null
             and created_at >= ${range.from}::date and created_at < (${range.to}::date + 1)
             and ad_id is not null
           group by 1, 2
        `)
        .then(toRows),
    ]);

    const leads = new Map<string, number>();
    const bookings = new Map<string, { count: number; revenue: number }>();
    for (const row of leadRows) leads.set(`${row.level}:${row.id}`, Number(row.leads ?? 0));
    for (const row of bookingRows) {
      bookings.set(`${row.level}:${row.id}`, { count: Number(row.bookings ?? 0), revenue: Number(row.revenue ?? 0) });
    }

    return {
      for(level: 'campaign' | 'ad_group' | 'ad', id: string, spend: number | null) {
        const leadCount = leads.get(`${level}:${id}`) ?? 0;
        const booking = bookings.get(`${level}:${id}`) ?? { count: 0, revenue: 0 };
        // A cost needs a measured spend on both sides. Null spend means nobody
        // reported spend for this entity in the range, so no cost exists yet -
        // say that instead of dividing into a zero.
        const spendKnown = spend !== null && Number.isFinite(spend) && spend > 0;
        const spendNote = 'لا إنفاق مسجّل لهذا المستوى في الفترة: التكلفة غير قابلة للحساب';
        return {
          leads: leadCount,
          bookings: booking.count,
          revenue: booking.revenue,
          spend: spendKnown ? spend : null,
          costPerLead: spendKnown && leadCount > 0 ? Number((spend! / leadCount).toFixed(2)) : null,
          costPerLeadNote: !spendKnown
            ? spendNote
            : leadCount === 0
              ? 'لا ليدز منسوبة لهذا المستوى في الفترة: تكلفة الليد غير قابلة للحساب'
              : null,
          costPerBooking: spendKnown && booking.count > 0 ? Number((spend! / booking.count).toFixed(2)) : null,
          costPerBookingNote: !spendKnown
            ? spendNote
            : booking.count === 0
              ? 'لا حجوزات منسوبة لهذا المستوى في الفترة: تكلفة الحجز غير قابلة للحساب'
              : null,
        };
      },
    };
  }

  /**
   * Figures per ad group and per ad. The daily-grain view answers campaign
   * questions; these two levels are read from the snapshots the writers record
   * for them, so a level nobody has measured yet comes back with `hasData`
   * false and the page says so instead of showing a zero it did not measure.
   */
  private async entityPerformance(
    adAccountId: string,
    groupIds: string[],
    adIds: string[],
    range: DateRange,
  ): Promise<{ groups: EntityPerformance[]; ads: EntityPerformance[] }> {
    const ids = [...groupIds, ...adIds];
    if (ids.length === 0) return { groups: [], ads: [] };

    const rows = await this.database
      .execute(sql`
        select entity_type, entity_id, metric, sum(value)::float as value
        from metric_snapshots
        where ad_account_id = ${adAccountId}
          and entity_type in ('ad_group', 'ad')
          and entity_id in (${sql.join(
            ids.map((id) => sql`${id}`),
            sql`, `,
          )})
          and (captured_at at time zone 'UTC')::date >= ${range.from}::date
          and (captured_at at time zone 'UTC')::date <= ${range.to}::date
        group by 1, 2, 3
      `)
      .then(toRows);

    const buckets = new Map<string, Record<string, number>>();
    for (const row of rows) {
      const key = `${String(row.entity_type)}:${String(row.entity_id)}`;
      const bucket = buckets.get(key) ?? {};
      bucket[String(row.metric)] = Number(row.value ?? 0);
      buckets.set(key, bucket);
    }

    const build = (id: string, entityType: 'ad_group' | 'ad'): EntityPerformance => {
      const metrics = buckets.get(`${entityType}:${id}`) ?? {};
      const spend = Number(metrics.spend ?? 0);
      const impressions = Number(metrics.impressions ?? 0);
      const clicks = Number(metrics.clicks ?? 0);
      const conversions = Number(metrics.conversions ?? 0);
      return {
        id,
        hasData: Object.keys(metrics).length > 0,
        spend,
        impressions,
        clicks,
        conversions,
        ctr: impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : null,
        cpc: clicks > 0 ? Number((spend / clicks).toFixed(2)) : null,
        costPerResult: conversions > 0 ? Number((spend / conversions).toFixed(2)) : null,
      };
    };

    return {
      groups: groupIds.map((id) => build(id, 'ad_group')),
      ads: adIds.map((id) => build(id, 'ad')),
    };
  }

  listAudiences(adAccountId: string, includeArchived = false) {
    return this.database
      .select()
      .from(audiences)
      .where(
        includeArchived
          ? eq(audiences.adAccountId, adAccountId)
          : and(eq(audiences.adAccountId, adAccountId), isNull(audiences.archivedAt)),
      )
      .orderBy(sql`${audiences.size} desc nulls last`);
  }

  listCoupons(adAccountId: string, includeArchived = false) {
    return this.database
      .select()
      .from(coupons)
      .where(
        includeArchived
          ? eq(coupons.adAccountId, adAccountId)
          : and(eq(coupons.adAccountId, adAccountId), isNull(coupons.archivedAt)),
      )
      .orderBy(desc(coupons.createdAt));
  }

  listEmailCampaigns(adAccountId: string) {
    return this.database
      .select()
      .from(emailCampaigns)
      .where(eq(emailCampaigns.adAccountId, adAccountId))
      .orderBy(desc(emailCampaigns.createdAt));
  }

  async walletView(adAccountId: string) {
    const [wallet] = await this.database
      .select()
      .from(wallets)
      .where(eq(wallets.adAccountId, adAccountId))
      .limit(1);
    if (!wallet) return null;

    const ledger = await this.database
      .select()
      .from(walletTransactions)
      .where(eq(walletTransactions.walletId, wallet.id))
      .orderBy(desc(walletTransactions.createdAt))
      .limit(100);

    const series = await this.spendSeries(adAccountId, 30);
    const recent = series.slice(-7);
    const dailyBurn = recent.reduce((sum, row) => sum + Number(row.spend ?? 0), 0) / Math.max(recent.length, 1);
    const balance = Number(wallet.balance);
    const daysToZero = dailyBurn > 0 ? Math.floor(balance / dailyBurn) : null;

    return {
      wallet,
      ledger,
      dailyBurn: Number(dailyBurn.toFixed(2)),
      daysToZero,
      projectedZeroDate:
        daysToZero === null ? null : new Date(Date.now() + daysToZero * 86_400_000).toISOString().slice(0, 10),
      series: series.map((row) => ({ day: String(row.day), spend: Number(row.spend ?? 0) })),
    };
  }

  listAlerts(adAccountId: string) {
    return this.database
      .select()
      .from(alerts)
      .where(eq(alerts.adAccountId, adAccountId))
      .orderBy(desc(alerts.createdAt))
      .limit(50);
  }

  /**
   * Acknowledge one alert. The flag flip and its audit row share a transaction,
   * and the update only matches an alert that is still open, so two callers
   * racing on the same alert produce exactly one acknowledgement and one audit
   * row. A repeat call returns the row unchanged and writes nothing.
   */
  async acknowledgeAlert(adAccountId: string, alertId: string, actor: string, requestId?: string) {
    return this.database.transaction(async (tx) => {
      const updated = await tx
        .update(alerts)
        .set({ acknowledged: true })
        .where(and(eq(alerts.id, alertId), eq(alerts.adAccountId, adAccountId), eq(alerts.acknowledged, false)))
        .returning();

      const alert = updated[0];
      if (alert) {
        await tx.insert(auditEvents).values({
          id: newId('aud'),
          actorType: 'user',
          actorId: actor,
          action: 'alert.acknowledged',
          entityType: 'alert',
          entityId: alertId,
          adAccountId,
          before: { acknowledged: false },
          after: { acknowledged: true, kind: alert.kind, severity: alert.severity, title: alert.title },
          metadata: {},
          requestId: requestId ?? null,
        });
        return alert;
      }

      const existing = await tx
        .select()
        .from(alerts)
        .where(and(eq(alerts.id, alertId), eq(alerts.adAccountId, adAccountId)))
        .limit(1);
      if (existing.length === 0) {
        throw new NotFoundException('That alert is not on this account');
      }
      return existing[0];
    });
  }

  listGrants(adAccountId: string) {
    return this.database
      .select()
      .from(permissionGrants)
      .where(and(isNull(permissionGrants.revokedAt), eq(permissionGrants.adAccount, adAccountId)))
      .orderBy(asc(permissionGrants.subject), asc(permissionGrants.action));
  }

  listRules(adAccountId: string) {
    return this.database.select().from(rules).orderBy(asc(rules.priority));
  }

  async report(adAccountId: string, range: DateRange) {
    const rows = await this.database
      .execute(sql`
        select to_char(day, 'YYYY-MM-DD') as day,
               metric,
               sum(value)::float as value
        from metric_daily_grain
        where ad_account_id = ${adAccountId}
          and day >= ${range.from}::date
          and day <= ${range.to}::date
        group by 1, 2
        order by 1
      `)
      .then(toRows);

    const byDay = new Map<string, Record<string, number>>();
    for (const row of rows) {
      const day = String(row.day);
      const bucket = byDay.get(day) ?? {};
      bucket[String(row.metric)] = Number(row.value ?? 0);
      byDay.set(day, bucket);
    }
    return [...byDay.entries()].map(([day, metrics]) => ({ day, ...metrics }));
  }
}

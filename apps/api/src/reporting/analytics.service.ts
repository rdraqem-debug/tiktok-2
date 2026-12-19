import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { adGroups, campaigns, type Database } from '@raqeem/db';
import { randomUUID } from 'node:crypto';
import {
  COMPARISON_ORDER,
  buildBreakdown,
  buildRange,
  buildReportPdf,
  buildReportXlsx,
  buildTrend,
  compareTotals,
  countEmptyRows,
  previousRange,
  selectGrain,
  sortBreakdown,
  totalsFromValues,
} from '@raqeem/reporting';
import type {
  BreakdownLevel,
  BreakdownRow,
  GrainRow,
  MetricTotals,
  MetricValues,
  ReportModel,
  ReportNote,
  ReportQuery,
  RowSource,
} from '@raqeem/reporting';
import { asc, eq, sql } from 'drizzle-orm';
import { DB } from '../common/tokens';
import type { AcquisitionFigures } from './reporting.service';
import { ReportingService } from './reporting.service';

type Row = Record<string, unknown>;

const STORED = "'spend','impressions','clicks','conversions','reach','frequency','video_views'";

/** The report model plus the acquisition figures attached to each breakdown row. */
export type AnalyticsModelWithAcquisition = ReportModel & {
  breakdown: Array<BreakdownRow & { acquisition: AcquisitionFigures | null }>;
};

interface DailyMetricRow {
  day: string;
  entityId: string;
  /** For an ad-group row, its parent campaign. */
  campaignId: string;
  metric: string;
  value: number;
  /** A campaign row the importer summed from its own ad-group rows. */
  derivedFromGroups: boolean;
}

interface AccountRow {
  id: string;
  name: string;
  currency: string | null;
  timezone: string | null;
}

interface Aggregated {
  byDay: Map<string, Record<string, number>>;
  byEntity: Map<string, Record<string, number>>;
  all: Record<string, number>;
}

function add(target: Record<string, number>, metric: string, value: number): void {
  target[metric] = (target[metric] ?? 0) + value;
}

interface AggregatableRow {
  day: string;
  metric: string;
  value: number;
  /** Present on raw rows; grain-selected rows only need the day and the metric. */
  entityId?: string;
}

function aggregate(rows: AggregatableRow[]): Aggregated {
  const byDay = new Map<string, Record<string, number>>();
  const byEntity = new Map<string, Record<string, number>>();
  const all: Record<string, number> = {};
  for (const row of rows) {
    const value = Number(row.value);
    if (!Number.isFinite(value)) continue;
    const dayBucket = byDay.get(row.day) ?? {};
    add(dayBucket, row.metric, value);
    byDay.set(row.day, dayBucket);
    const entityId = row.entityId ?? '';
    const entityBucket = byEntity.get(entityId) ?? {};
    add(entityBucket, row.metric, value);
    byEntity.set(entityId, entityBucket);
    add(all, row.metric, value);
  }
  return { byDay, byEntity, all };
}

function toGrainRows(rows: DailyMetricRow[]): GrainRow[] {
  return rows.map((row) => ({
    day: row.day,
    campaignId: row.campaignId,
    metric: row.metric,
    value: row.value,
    adGroupId: row.entityId,
    derivedFromGroups: row.derivedFromGroups,
  }));
}

/**
 * Analytics reads metric_snapshots, the same table the sync and the importer
 * write to.
 *
 * Totals are summed from one grain per campaign, day and metric: a metric is
 * taken from the campaign's own row when that row carries it and from the
 * campaign's ad-group rows when it does not. A campaign with a total on a day
 * and another campaign with only group rows on that same day both count, once
 * each, and the same money is never added twice.
 */
@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(DB) private readonly database: Database,
    // The same acquisition figures the campaign screens show, so a lead is
    // counted one way on every page.
    @Inject(ReportingService) private readonly reporting: ReportingService,
  ) {}

  private async account(adAccountId: string): Promise<AccountRow | null> {
    const rows = (await this.database.execute(sql`
      select id, name, currency, timezone
      from ad_accounts
      where id = ${adAccountId}
      limit 1
    `)) as unknown as Row[];
    const row = rows[0];
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      currency: row.currency === null ? null : String(row.currency),
      timezone: row.timezone === null ? null : String(row.timezone),
    };
  }

  /** The currency the stored rows themselves carry, used when the account has none. */
  private async dataCurrency(adAccountId: string, from: string, to: string): Promise<string | null> {
    const rows = (await this.database.execute(sql`
      select distinct dimensions->>'currency' as currency
      from metric_snapshots
      where ad_account_id = ${adAccountId}
        and dimensions->>'currency' is not null
        and captured_at >= ${from}::date
        and captured_at < (${to}::date + interval '1 day')
      limit 3
    `)) as unknown as Row[];
    const values = rows.map((row) => String(row.currency)).filter((value) => value.length > 0);
    return values.length === 1 ? values[0]! : null;
  }

  /** How many ad groups each campaign has, so a partial group slice is visible. */
  private async expectedGroups(adAccountId: string): Promise<Map<string, number>> {
    const rows = (await this.database.execute(sql`
      select campaign_id, count(*)::int as groups
      from ad_groups
      where ad_account_id = ${adAccountId}
      group by 1
    `)) as unknown as Row[];
    return new Map(rows.map((row) => [String(row.campaign_id), Number(row.groups ?? 0)]));
  }

  private async daily(
    adAccountId: string,
    from: string,
    to: string,
    entityType: 'campaign' | 'ad_group',
    timezone: string,
  ): Promise<DailyMetricRow[]> {
    const rows = (await this.database.execute(sql`
      select to_char(m.captured_at at time zone ${timezone}, 'YYYY-MM-DD') as day,
             m.entity_id,
             case
               when m.entity_type = 'ad_group' then coalesce(g.campaign_id, m.entity_id)
               else m.entity_id
             end as campaign_id,
             m.metric,
             sum(m.value)::float as value,
             bool_or(m.entity_type = 'campaign' and coalesce(m.dimensions->>'grain', 'campaign') = 'ad_group') as derived_from_groups
      from metric_snapshots m
      left join ad_groups g on g.id = m.entity_id
      where m.ad_account_id = ${adAccountId}
        and m.entity_type = ${entityType}
        and m.metric in (${sql.raw(STORED)})
        and m.captured_at >= ${from}::date
        and m.captured_at < (${to}::date + interval '1 day')
      group by 1, 2, 3, 4
    `)) as unknown as Row[];
    return rows.map((row) => ({
      day: String(row.day),
      entityId: String(row.entity_id),
      campaignId: String(row.campaign_id),
      metric: String(row.metric),
      value: Number(row.value ?? 0),
      derivedFromGroups: row.derived_from_groups === true,
    }));
  }

  /** The campaign breakdown, built from the grain-selected rows so it adds up. */
  private async campaignRows(
    adAccountId: string,
    selected: Array<{ day: string; campaignId: string; metric: string; value: number }>,
    totalSpend: number,
  ): Promise<BreakdownRow[]> {
    const campaignsInAccount = await this.database
      .select({ id: campaigns.id, name: campaigns.name, status: campaigns.status })
      .from(campaigns)
      .where(eq(campaigns.adAccountId, adAccountId))
      .orderBy(asc(campaigns.name));

    const values = new Map<string, Record<string, number>>();
    const fromGroups = new Map<string, boolean>();
    const fromOwn = new Map<string, boolean>();
    for (const row of selected) {
      const bucket = values.get(row.campaignId) ?? {};
      add(bucket, row.metric, Number(row.value));
      values.set(row.campaignId, bucket);
      fromOwn.set(row.campaignId, true);
    }
    for (const row of selected) {
      if (row.campaignId) fromOwn.set(row.campaignId, fromOwn.get(row.campaignId) ?? false);
    }
    void fromGroups;

    return buildBreakdown(
      campaignsInAccount.map((campaign) => ({
        key: campaign.id,
        name: campaign.name,
        status: campaign.status,
        source: 'campaign' as RowSource,
        values: values.get(campaign.id) ?? {},
        hasData: values.has(campaign.id),
      })),
      totalSpend,
    );
  }

  private async breakdownRows(
    adAccountId: string,
    level: BreakdownLevel,
    rows: DailyMetricRow[],
    trend: ReturnType<typeof buildTrend>,
    totalSpend: number,
    selected: Array<{ day: string; campaignId: string; metric: string; value: number }>,
    groupSourcedCampaigns: Set<string>,
    unsafeCampaigns: Set<string>,
    unsafeCampaignDays: Set<string>,
  ): Promise<BreakdownRow[]> {
    if (level === 'day') {
      const unsafeDays = new Set(
        [...unsafeCampaignDays].map((pair) => pair.split('|')[1] ?? '').filter((day) => day.length > 0),
      );
      return buildBreakdown(
        trend.map((point) => ({
          key: point.day,
          name: point.day,
          source: 'day' as RowSource,
          values: point as unknown as MetricValues,
          hasData: true,
        })),
        totalSpend,
        unsafeDays,
      );
    }

    if (level === 'campaign') {
      const rowsOut = await this.campaignRows(adAccountId, selected, totalSpend);
      return rowsOut.map((row) => {
        const unsafe = unsafeCampaigns.has(row.key);
        return {
          ...row,
          source: groupSourcedCampaigns.has(row.key) ? ('ad_group' as RowSource) : ('campaign' as RowSource),
          totals: unsafe
            ? { ...row.totals, ctr: null, cpc: null, cpm: null, costPerConversion: null }
            : row.totals,
        };
      });
    }

    const entityValues = aggregate(rows).byEntity;
    const groups = await this.database
      .select({
        id: adGroups.id,
        name: adGroups.name,
        status: adGroups.status,
        campaignId: adGroups.campaignId,
        campaignName: campaigns.name,
      })
      .from(adGroups)
      .leftJoin(campaigns, eq(campaigns.id, adGroups.campaignId))
      .where(eq(adGroups.adAccountId, adAccountId))
      .orderBy(asc(campaigns.name), asc(adGroups.name));
    return buildBreakdown(
      groups.map((group) => ({
        key: group.id,
        name: group.name,
        status: group.status,
        parentKey: group.campaignId,
        parentName: group.campaignName ?? null,
        source: 'ad_group' as RowSource,
        values: entityValues.get(group.id) ?? {},
        hasData: entityValues.has(group.id),
      })),
      totalSpend,
    );
  }

  async model(adAccountId: string, query: ReportQuery): Promise<AnalyticsModelWithAcquisition> {
    const account = await this.account(adAccountId);
    if (!account) throw new NotFoundException(`account ${adAccountId} not found`);

    const timezone = account.timezone ?? 'UTC';
    const range = buildRange(query.from, query.to);
    const prior = previousRange(range);

    const [campaignCurrent, adGroupCurrent, campaignPrevious, adGroupPrevious] = await Promise.all([
      this.daily(adAccountId, range.from, range.to, 'campaign', timezone),
      this.daily(adAccountId, range.from, range.to, 'ad_group', timezone),
      this.daily(adAccountId, prior.from, prior.to, 'campaign', timezone),
      this.daily(adAccountId, prior.from, prior.to, 'ad_group', timezone),
    ]);

    const groupsPerCampaign = await this.expectedGroups(adAccountId);
    const selection = selectGrain(toGrainRows(campaignCurrent), toGrainRows(adGroupCurrent), {
      expectedGroups: groupsPerCampaign,
    });
    const previousSelection = selectGrain(toGrainRows(campaignPrevious), toGrainRows(adGroupPrevious), {
      expectedGroups: groupsPerCampaign,
    });
    const baseLevel: ReportModel['baseLevel'] = selection.level;

    const current = aggregate(selection.rows);
    // Ratios across a window that mixes populations are undefined, not estimated.
    const ratiosSafe = selection.unsafeCampaignDays.size === 0;
    const totals = totalsFromValues(current.all, { ratios: ratiosSafe });
    const previousTotals: MetricTotals = totalsFromValues(aggregate(previousSelection.rows).all, {
      ratios: previousSelection.unsafeCampaignDays.size === 0,
    });
    // No rows in the earlier window is not a measured zero: there is nothing to
    // compare against, and the comparison says so instead of inventing a change.
    const previousHasData = previousSelection.rows.length > 0;
    const currentHasData = selection.rows.length > 0;
    const trend = buildTrend([...current.byDay.entries()].map(([day, values]) => ({ day, values })));

    const levelRows =
      query.level === 'campaign' ? campaignCurrent : query.level === 'ad_group' ? adGroupCurrent : [];

    const builtBreakdown = await this.breakdownRows(
      adAccountId,
      query.level,
      levelRows,
      trend,
      totals.spend,
      selection.rows,
      selection.campaignsFromGroups,
      selection.unsafeCampaigns,
      selection.unsafeCampaignDays,
    );
    // What the spend bought sits on each row beside the numbers it came from.
    // The day level has no campaign or ad group to attribute to, so it carries
    // no acquisition figures at all rather than a misleading zero.
    const acquisitionTable =
      query.level === 'day' ? null : await this.reporting.acquisition(adAccountId, range);
    const breakdown = sortBreakdown(builtBreakdown, query.sort, query.dir).map((row) => ({
      ...row,
      acquisition: acquisitionTable
        ? acquisitionTable.for(
            query.level === 'campaign' ? 'campaign' : 'ad_group',
            row.key,
            row.hasData ? row.totals.spend : null,
          )
        : null,
    }));

    const currency = account.currency ?? (await this.dataCurrency(adAccountId, range.from, range.to)) ?? '';

    const notes: ReportNote[] = [];
    if (!previousHasData) {
      notes.push({
        kind: 'info',
        text: `لا توجد قياسات مسجّلة في الفترة السابقة (${prior.from} إلى ${prior.to})، لذلك لا توجد مقارنة: أرقام الفترة الحالية معروضة وحدها، وكل خلية مقارنة تظهر «لا بيانات سابقة» بدل صفر أو نسبة مضللة.`,
      });
    }
    if (baseLevel === 'none') {
      notes.push({
        kind: 'warning',
        text: 'لا توجد قياسات مسجّلة لهذا الحساب في الفترة المختارة، لذلك كل الأرقام أصفار. ارفع تصديرًا من Ads Manager أو شغّل المزامنة أولًا.',
      });
    }
    if (selection.rowsFromAdGroup > 0) {
      notes.push({
        kind: 'info',
        text: `عدد ${selection.campaignsFromGroups.size} حملة فيها قياس واحد على الأقل مأخوذ من صفوف مجموعاتها لا من صفوف الحملة، لأن صف الحملة لذلك اليوم لا يحمل هذا المؤشر. هذه الأرقام مجموع المجموعات، ولا تُقدَّم على أنها إجمالي الحملة الكامل.`,
      });
    }
    if (selection.unsafeCampaignDays.size > 0) {
      notes.push({
        kind: 'warning',
        text: `عدد ${selection.unsafeCampaignDays.size} حالة (حملة/يوم) مؤشراتها من مصادر مختلفة أو من جزء من مجموعاتها، لذلك لا نحسب نسبًا مثل نسبة النقر أو تكلفة النقر عليها: قسمة إنفاق كامل الحملة على نقرات جزء من مجموعاتها تعطي رقمًا مضللًا. تظهر هذه النسب «—» حتى تكتمل التغطية.`,
      });
    }
    const emptyRows = countEmptyRows(builtBreakdown);
    if (query.level === 'ad_group' && emptyRows > 0) {
      notes.push({
        kind: 'warning',
        text: `عدد ${emptyRows} مجموعة إعلانية بلا قياسات في هذه الفترة: المزامنة ومسار استيراد التصدير يكتبان مستوى الحملة فقط، لذلك لا نوزّع أرقام الحملة على مجموعاتها ونعرضها فارغة بدل أن نخترع توزيعًا.`,
      });
    } else if (emptyRows > 0) {
      notes.push({
        kind: 'info',
        text: `عدد ${emptyRows} صفًّا بلا قياسات في هذه الفترة، معروض بشرطة بدل الصفر.`,
      });
    }
    notes.push({
      kind: 'info',
      text: 'الوصول والتكرار غير قابلين للجمع: يُسجَّلان لكل صف على حدة، وجمعهما على فترة أو عبر حملات يعدّ الشخص نفسه أكثر من مرة. لذلك لا يظهر لهما إجمالي هنا، ويبقيان في الصفوف الخام التي وصلت من الملف.',
    });
    if (currency === '') {
      notes.push({
        kind: 'warning',
        text: 'لا توجد عملة مسجّلة لهذا الحساب ولا في صفوف القياس، لذلك الأرقام تظهر بدون رمز عملة.',
      });
    }

    return {
      account: { id: account.id, name: account.name, currency: account.currency, timezone: account.timezone },
      currency,
      level: query.level,
      baseLevel,
      grainRows: { campaign: selection.rowsFromCampaign, adGroup: selection.rowsFromAdGroup },
      ratiosAvailable: ratiosSafe,
      campaignsFromGroups: selection.campaignsFromGroups.size,
      range,
      previousRange: prior,
      generatedAt: new Date().toISOString(),
      totals,
      previousTotals,
      previousRowCount: previousSelection.rows.length,
      comparison: compareTotals(totals, previousTotals, COMPARISON_ORDER, {
        previousHasData,
        currentHasData,
      }),
      trend,
      breakdown,
      emptyRows,
      notes,
    };
  }

  /** Builds the file the screen is showing and records that it was produced. */
  async exportFile(
    adAccountId: string,
    query: ReportQuery,
    format: 'xlsx' | 'pdf',
    actor: string,
  ): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
    const model = await this.model(adAccountId, query);
    const buffer = format === 'pdf' ? await buildReportPdf(model) : await buildReportXlsx(model);
    const filename = `raqeem-${query.level}-${query.from}_${query.to}.${format}`;
    const contentType =
      format === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

    await this.database.execute(sql`
      insert into report_exports (
        id, ad_account_id, format, level, range_from, range_to, sort, dir, row_count, byte_size, created_by
      ) values (
        ${`rexp_${randomUUID()}`}, ${adAccountId}, ${format}, ${query.level},
        ${query.from}::date, ${query.to}::date, ${query.sort}, ${query.dir},
        ${model.breakdown.length}, ${buffer.byteLength}, ${actor}
      )
    `);

    return { buffer, filename, contentType };
  }
}

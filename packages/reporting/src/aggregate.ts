import { readMetric, metricSpec } from './metrics';
import type {
  BreakdownLevel,
  BreakdownRow,
  DateRange,
  MetricTotals,
  MetricValues,
  ReportMetric,
  TrendPoint,
} from './types';

/** Stored metric names, exactly as the sync and the CSV importer write them. */
export const STORED_METRICS = [
  'spend',
  'impressions',
  'clicks',
  'conversions',
  'reach',
  'frequency',
  'video_views',
] as const;

export const EMPTY_TOTALS: MetricTotals = {
  spend: 0,
  impressions: 0,
  clicks: 0,
  conversions: 0,
  reach: null,
  frequency: null,
  videoViews: null,
  ctr: null,
  cpc: null,
  cpm: null,
  costPerConversion: null,
};

function num(values: MetricValues, key: string): number | null {
  const raw = values[key];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  return raw;
}

function ratio(numerator: number, denominator: number, scale: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null;
  return (numerator / denominator) * scale;
}

/**
 * Ratios are recomputed from the summed counters, never averaged across days:
 * an average of daily CTRs is not the period's CTR.
 */
export interface TotalsOptions {
  /**
   * False when the counters behind the ratios do not cover the same population.
   * A ratio is then undefined rather than computed across mismatched coverage.
   */
  ratios?: boolean;
}

export function totalsFromValues(values: MetricValues, options: TotalsOptions = {}): MetricTotals {
  const ratiosAllowed = options.ratios !== false;
  const spend = num(values, 'spend') ?? 0;
  const impressions = num(values, 'impressions') ?? 0;
  const clicks = num(values, 'clicks') ?? 0;
  const conversions = num(values, 'conversions') ?? 0;
  const videoViews = num(values, 'video_views');
  // Reach counts people and frequency is derived from it: neither is additive,
  // so a period total for them would count the same person several times. They
  // stay null at every aggregated level and the screen says why.
  const reach: number | null = null;
  const frequency: number | null = null;
  return {
    spend: round(spend, 2),
    impressions: Math.round(impressions),
    clicks: Math.round(clicks),
    conversions: Math.round(conversions),
    reach,
    frequency,
    videoViews: videoViews === null ? null : Math.round(videoViews),
    ctr: ratiosAllowed ? ratioOrNull(clicks, impressions, 100) : null,
    cpc: ratiosAllowed ? ratioOrNull(spend, clicks, 1) : null,
    cpm: ratiosAllowed ? ratioOrNull(spend, impressions, 1000) : null,
    costPerConversion: ratiosAllowed ? ratioOrNull(spend, conversions, 1) : null,
  };
}

function ratioOrNull(numerator: number, denominator: number, scale: number): number | null {
  const value = ratio(numerator, denominator, scale);
  return value === null ? null : round(value, 2);
}

export function round(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/** Adds only the metrics that are safe to add; reach and frequency are skipped. */
export function addValues(target: Record<string, number>, source: MetricValues): void {
  for (const metric of STORED_METRICS) {
    if (metric === 'reach' || metric === 'frequency') continue;
    const value = num(source, metric);
    if (value === null) continue;
    target[metric] = (target[metric] ?? 0) + value;
  }
}

/** Day rows arrive as `{ day, values }`; the trend prints derived metrics per day. */
export function buildTrend(rows: Array<{ day: string; values: MetricValues }>): TrendPoint[] {
  return rows
    .map((row) => ({ day: row.day, ...totalsFromValues(row.values) }))
    .sort((left, right) => left.day.localeCompare(right.day));
}

export interface BreakdownInput {
  key: string;
  name: string;
  source?: BreakdownRow['source'];
  parentKey?: string | null;
  parentName?: string | null;
  status?: string | null;
  values: MetricValues;
  hasData: boolean;
}

export function buildBreakdown(
  rows: BreakdownInput[],
  totalSpend: number,
  unsafeRatios?: ReadonlySet<string>,
): BreakdownRow[] {
  return rows.map((row) => {
    const totals = totalsFromValues(row.values, { ratios: !unsafeRatios?.has(row.key) });
    return {
      key: row.key,
      name: row.name,
      source: row.source ?? 'campaign',
      parentKey: row.parentKey ?? null,
      parentName: row.parentName ?? null,
      status: row.status ?? null,
      totals,
      shareOfSpend: totalSpend > 0 ? round(totals.spend / totalSpend, 4) : 0,
      hasData: row.hasData,
    };
  });
}

/**
 * Sorting happens on the model, not in SQL, so the screen and the exported file
 * are sorted by the same rule and an empty row cannot jump to the top by luck.
 */
export function sortBreakdown(
  rows: BreakdownRow[],
  sort: ReportMetric,
  dir: 'asc' | 'desc',
): BreakdownRow[] {
  const factor = dir === 'asc' ? 1 : -1;
  // A row with no metrics never floats to the top on an ascending sort: it has
  // no value to rank, so it stays at the bottom of either direction.
  const copy = [...rows].sort((left, right) => Number(right.hasData) - Number(left.hasData));
  const withData = copy.filter((row) => row.hasData);
  const withoutData = copy.filter((row) => !row.hasData);
  withData.sort((left, right) => {
    const leftValue = readMetric(left.totals, sort) ?? Number.NEGATIVE_INFINITY;
    const rightValue = readMetric(right.totals, sort) ?? Number.NEGATIVE_INFINITY;
    if (leftValue === rightValue) {
      // Stable tie-break: the bigger spender first, then the name, so a repeated
      // request renders the same order every time.
      if (left.totals.spend !== right.totals.spend) return right.totals.spend - left.totals.spend;
      return left.name.localeCompare(right.name, 'ar');
    }
    return (leftValue - rightValue) * factor;
  });
  return [...withData, ...withoutData];
}

export function countEmptyRows(rows: BreakdownRow[]): number {
  return rows.filter((row) => !row.hasData).length;
}

/** Inclusive day count, e.g. 2026-12-01..2026-12-01 is one day. */
export function rangeDays(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

export function buildRange(from: string, to: string): DateRange {
  return { from, to, days: rangeDays(from, to) };
}

/** The equally long window that ends the day before `from`. */
export function previousRange(range: DateRange): DateRange {
  const start = Date.parse(`${range.from}T00:00:00Z`);
  const end = start - 86_400_000;
  const previousFrom = new Date(end - (range.days - 1) * 86_400_000).toISOString().slice(0, 10);
  return { from: previousFrom, to: new Date(end).toISOString().slice(0, 10), days: range.days };
}

export function levelLabel(level: BreakdownLevel): string {
  switch (level) {
    case 'day':
      return 'يوم';
    case 'campaign':
      return 'حملة';
    default:
      return 'مجموعة إعلانية';
  }
}

export function metricLabel(metric: ReportMetric): string {
  return metricSpec(metric).label;
}

export interface GrainRow {
  day: string;
  /** The campaign this row belongs to; for an ad-group row, its parent campaign. */
  campaignId: string;
  metric: string;
  value: number;
  /** Only set on ad-group rows. */
  adGroupId?: string;
  /**
   * Set on a campaign row that was written as the sum of ad-group rows (an
   * ad-group import), not read from a campaign-level export. Such a row is only
   * as complete as the group slice it came from.
   */
  derivedFromGroups?: boolean;
}

export type Grain = 'campaign' | 'ad_group';

export interface GrainSelection {
  /** One row per campaign, day and metric, after precedence is applied. */
  rows: GrainRow[];
  /** `${campaign}|${day}|${metric}` keys that came from ad-group rows. */
  fromGroups: Set<string>;
  /** `${campaign}|${day}` pairs where at least one metric came from ad-group rows. */
  campaignDaysFromGroups: Set<string>;
  /** Campaigns with at least one metric answered by their ad-group rows. */
  campaignsFromGroups: Set<string>;
  /** The grain that answered every row, or 'mixed', or 'none'. */
  level: Grain | 'mixed' | 'none';
  rowsFromCampaign: number;
  rowsFromAdGroup: number;
  /**
   * Campaign-days where a ratio would divide metrics from different
   * populations: some metrics came from the campaign row and others from a
   * subset of its groups, or the group rows do not cover every group the
   * campaign has. Ratios are undefined there.
   */
  unsafeCampaignDays: Set<string>;
  /** Campaigns with at least one unsafe campaign-day. */
  unsafeCampaigns: Set<string>;
}

function key(campaignId: string, day: string, metric: string): string {
  return `${campaignId}|${day}|${metric}`;
}

/**
 * Precedence is per campaign, day **and metric**, never per day.
 *
 * If campaign A has its own total for a day and campaign B only has ad-group
 * rows for that same day, both are counted: A from its own row, B from its
 * groups. Within one campaign-day a metric is taken from the campaign row when
 * that row carries it, and from the campaign's ad-group rows otherwise, so a
 * metric is never counted twice and a metric the campaign row omits is not lost.
 *
 * Rows answered by groups are recorded, because a group sum is not proof that it
 * is the campaign's whole total: `campaignDaysFromGroups` says where that is the
 * case so the report can mark it instead of presenting it as the campaign.
 */
export interface GrainOptions {
  /** How many ad groups each campaign has, so a partial group slice is visible. */
  expectedGroups?: ReadonlyMap<string, number>;
}

export function selectGrain(
  campaignRows: GrainRow[],
  adGroupRows: GrainRow[],
  options: GrainOptions = {},
): GrainSelection {
  const campaignKeys = new Set(campaignRows.map((row) => key(row.campaignId, row.day, row.metric)));
  const rows: GrainRow[] = [...campaignRows];
  const fromGroups = new Set<string>();
  const campaignDaysFromGroups = new Set<string>();
  const campaignsFromGroups = new Set<string>();

  const groupTotals = new Map<string, GrainRow>();
  for (const row of adGroupRows) {
    const k = key(row.campaignId, row.day, row.metric);
    if (campaignKeys.has(k)) continue;
    const existing = groupTotals.get(k);
    if (existing) {
      existing.value += row.value;
    } else {
      groupTotals.set(k, { ...row, adGroupId: undefined });
    }
  }

  for (const [k, row] of groupTotals) {
    rows.push(row);
    fromGroups.add(k);
    campaignDaysFromGroups.add(`${row.campaignId}|${row.day}`);
    campaignsFromGroups.add(row.campaignId);
  }

  const rowsFromAdGroup = groupTotals.size;
  const rowsFromCampaign = campaignRows.length;
  const level: GrainSelection['level'] =
    rows.length === 0
      ? 'none'
      : rowsFromAdGroup === 0
        ? 'campaign'
        : rowsFromCampaign === 0
          ? 'ad_group'
          : 'mixed';

  // A ratio is only honest when numerator and denominator describe the same
  // population. Within a campaign-day that means one source for every metric
  // the ratios use, and a group source only when it covers all the groups.
  const campaignMetrics = new Map<string, Set<string>>();
  const campaignSums = new Set<string>();
  for (const row of campaignRows) {
    const pair = `${row.campaignId}|${row.day}`;
    const set = campaignMetrics.get(pair) ?? new Set<string>();
    set.add(row.metric);
    campaignMetrics.set(pair, set);
    if (row.derivedFromGroups) campaignSums.add(pair);
  }
  const groupMetrics = new Map<string, Set<string>>();
  const groupCount = new Map<string, Set<string>>();
  for (const row of adGroupRows) {
    const pair = `${row.campaignId}|${row.day}`;
    const set = groupMetrics.get(pair) ?? new Set<string>();
    set.add(row.metric);
    groupMetrics.set(pair, set);
    const groups = groupCount.get(pair) ?? new Set<string>();
    if (row.adGroupId) groups.add(row.adGroupId);
    groupCount.set(pair, groups);
  }

  const unsafeCampaignDays = new Set<string>();
  const unsafeCampaigns = new Set<string>();
  const markUnsafe = (pair: string): void => {
    unsafeCampaignDays.add(pair);
    unsafeCampaigns.add(pair.split('|')[0]!);
  };

  for (const pair of new Set([...campaignMetrics.keys(), ...groupMetrics.keys()])) {
    const campaignSet = campaignMetrics.get(pair) ?? new Set<string>();
    const groupSet = groupMetrics.get(pair) ?? new Set<string>();
    // A metric the campaign row carries is answered by the campaign row; a metric
    // that exists only in the group rows comes from a different population, so a
    // ratio would divide two of them.
    const groupOnly = [...groupSet].some((metric) => !campaignSet.has(metric));
    if (campaignSet.size > 0 && groupOnly) {
      markUnsafe(pair);
      continue;
    }
    // A campaign row that an ad-group import wrote is a sum of that file's groups.
    // It answers every metric, but only for the groups the file named, so the
    // coverage check still applies to it.
    const answeredByGroups = groupOnly || campaignSet.size === 0 || campaignSums.has(pair);
    if (!answeredByGroups) continue;
    const campaignId = pair.split('|')[0]!;
    const expected = options.expectedGroups?.get(campaignId);
    const seen = groupCount.get(pair)?.size ?? 0;
    if (typeof expected === 'number' && seen < expected) markUnsafe(pair);
  }

  return {
    rows,
    fromGroups,
    campaignDaysFromGroups,
    campaignsFromGroups,
    level,
    rowsFromCampaign,
    rowsFromAdGroup,
    unsafeCampaignDays,
    unsafeCampaigns,
  };
}

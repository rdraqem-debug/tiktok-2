/**
 * The shapes the analytics screen, the Excel workbook and the PDF all render.
 * One model is built per request; the three outputs never recompute anything,
 * so a downloaded file always says exactly what the screen says.
 */

export type BreakdownLevel = 'day' | 'campaign' | 'ad_group';

/** Metrics stored as rows in metric_snapshots. */
export type StoredMetric = 'spend' | 'impressions' | 'clicks' | 'conversions' | 'reach' | 'frequency' | 'video_views';

/** Metrics the report derives from the stored ones. */
export type DerivedMetric = 'ctr' | 'cpc' | 'cpm' | 'cost_per_conversion';

export type ReportMetric = StoredMetric | DerivedMetric;

export type MetricKind = 'money' | 'count' | 'percent' | 'ratio';

export interface MetricTotals {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  reach: number | null;
  frequency: number | null;
  videoViews: number | null;
  /** Derived rates are null when their denominator is zero: an undefined rate
   *  is not a rate of zero, and printing 0.00 ر.س for "no clicks yet" is a lie. */
  ctr: number | null;
  cpc: number | null;
  cpm: number | null;
  costPerConversion: number | null;
}

export interface MetricValues {
  [metric: string]: number | null | undefined;
}

export interface TrendPoint extends MetricTotals {
  day: string;
}

/** Where a row's numbers came from. A campaign row answered by its groups is
 *  not the campaign's own total, so the report says so instead of implying it. */
export type RowSource = 'campaign' | 'ad_group' | 'mixed' | 'day';

export interface BreakdownRow {
  key: string;
  name: string;
  source: RowSource;
  parentKey: string | null;
  parentName: string | null;
  status: string | null;
  totals: MetricTotals;
  /** Share of the period's total spend, 0..1. Zero when the period has no spend. */
  shareOfSpend: number;
  /** False when the entity exists but no metric row was stored for it in the period. */
  hasData: boolean;
}

export type Direction = 'up' | 'down' | 'flat';

export type Judgement = 'better' | 'worse' | 'flat' | 'unknown';

/**
 * Why a comparison is or is not available. `no-previous-data` means the earlier
 * window holds no rows at all, which is not the same thing as a measured zero.
 */
export type ComparisonCoverage =
  | 'comparable'
  | 'no-previous-data'
  | 'no-current-data'
  | 'metric-missing';

export interface ComparisonEntry {
  key: ReportMetric;
  label: string;
  kind: MetricKind;
  lowerIsBetter: boolean;
  /** Only efficiency rates carry a verdict; a volume metric is a measurement. */
  judgeable: boolean;
  coverage: ComparisonCoverage;
  current: number | null;
  previous: number | null;
  /** Absolute change, current minus previous. Null when either side is missing. */
  delta: number | null;
  /** Percent change. Null when the previous value is missing or zero, because a
   *  percentage against zero is not a number anyone can act on. */
  deltaPct: number | null;
  direction: Direction;
  better: Judgement;
}

export interface DateRange {
  from: string;
  to: string;
  days: number;
}

export interface ReportAccount {
  id: string;
  name: string;
  currency: string | null;
  timezone: string | null;
}

export interface ReportNote {
  kind: 'info' | 'warning';
  text: string;
}

export interface ReportModel {
  /** Rows the previous window holds; zero means there is nothing to compare against. */
  previousRowCount: number;
  account: ReportAccount;
  currency: string;
  level: BreakdownLevel;
  /** The grain the totals were summed from, chosen per day so two grains never
   *  double count; 'mixed' means some days came from campaign rows and others
   *  from ad-group rows because only that grain had them. */
  baseLevel: 'campaign' | 'ad_group' | 'mixed' | 'none';
  /** How many campaign-day-metric rows each grain answered. */
  grainRows: { campaign: number; adGroup: number };
  /** Campaigns whose numbers include at least one metric answered by their groups. */
  campaignsFromGroups: number;
  /** False when ratios in this window would divide different populations. */
  ratiosAvailable: boolean;
  range: DateRange;
  previousRange: DateRange;
  generatedAt: string;
  totals: MetricTotals;
  previousTotals: MetricTotals;
  comparison: ComparisonEntry[];
  trend: TrendPoint[];
  breakdown: BreakdownRow[];
  /** Rows the request asked for but the data cannot fill, e.g. ad groups with no rows. */
  emptyRows: number;
  notes: ReportNote[];
}

export interface ReportQuery {
  from: string;
  to: string;
  level: BreakdownLevel;
  sort: ReportMetric;
  dir: 'asc' | 'desc';
  trendMetric: ReportMetric;
}

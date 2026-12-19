import type { MetricKind, MetricTotals, ReportMetric } from './types';

/**
 * `additive` metrics add up over days and entities. `non-additive` ones do not:
 * reach counts people, so summing it across five days or two campaigns counts
 * the same person more than once, and frequency is derived from reach.
 */
export type Aggregation = 'additive' | 'non-additive';

export interface MetricSpec {
  key: ReportMetric;
  label: string;
  short: string;
  kind: MetricKind;
  /** True for cost metrics: a rise is worse, not better. */
  lowerIsBetter: boolean;
  decimals: number;
  aggregation: Aggregation;
}

/**
 * The one place a metric's name, direction, precision and additivity live. The
 * comparison table, the column headers and the exported files all read here.
 */
export const METRIC_SPECS: MetricSpec[] = [
  { key: 'spend', label: 'الإنفاق', short: 'الإنفاق', kind: 'money', lowerIsBetter: false, decimals: 2, aggregation: 'additive' },
  { key: 'impressions', label: 'الظهور', short: 'الظهور', kind: 'count', lowerIsBetter: false, decimals: 0, aggregation: 'additive' },
  { key: 'clicks', label: 'النقرات', short: 'النقرات', kind: 'count', lowerIsBetter: false, decimals: 0, aggregation: 'additive' },
  { key: 'ctr', label: 'نسبة النقر إلى الظهور', short: 'نسبة النقر', kind: 'percent', lowerIsBetter: false, decimals: 2, aggregation: 'additive' },
  { key: 'cpc', label: 'تكلفة النقرة', short: 'تكلفة النقرة', kind: 'money', lowerIsBetter: true, decimals: 2, aggregation: 'additive' },
  { key: 'cpm', label: 'تكلفة الألف ظهور', short: 'تكلفة الألف', kind: 'money', lowerIsBetter: true, decimals: 2, aggregation: 'additive' },
  { key: 'conversions', label: 'التحويلات', short: 'التحويلات', kind: 'count', lowerIsBetter: false, decimals: 0, aggregation: 'additive' },
  { key: 'cost_per_conversion', label: 'تكلفة التحويل', short: 'تكلفة التحويل', kind: 'money', lowerIsBetter: true, decimals: 2, aggregation: 'additive' },
  { key: 'reach', label: 'الوصول', short: 'الوصول', kind: 'count', lowerIsBetter: false, decimals: 0, aggregation: 'non-additive' },
  { key: 'frequency', label: 'التكرار', short: 'التكرار', kind: 'ratio', lowerIsBetter: true, decimals: 2, aggregation: 'non-additive' },
  { key: 'video_views', label: 'مشاهدات الفيديو', short: 'مشاهدات', kind: 'count', lowerIsBetter: false, decimals: 0, aggregation: 'additive' },
];

const BY_KEY = new Map<ReportMetric, MetricSpec>(METRIC_SPECS.map((spec) => [spec.key, spec]));

export function metricSpec(key: ReportMetric): MetricSpec {
  return BY_KEY.get(key) ?? METRIC_SPECS[0]!;
}

export function isReportMetric(value: string): value is ReportMetric {
  return BY_KEY.has(value as ReportMetric);
}

/** A non-additive metric is never summed; consumers must not treat it as a total. */
export function isAdditive(key: ReportMetric): boolean {
  return metricSpec(key).aggregation === 'additive';
}

export function readMetric(totals: MetricTotals, key: ReportMetric): number | null {
  switch (key) {
    case 'spend':
      return totals.spend;
    case 'impressions':
      return totals.impressions;
    case 'clicks':
      return totals.clicks;
    case 'conversions':
      return totals.conversions;
    case 'reach':
      return totals.reach;
    case 'frequency':
      return totals.frequency;
    case 'video_views':
      return totals.videoViews;
    case 'ctr':
      return totals.ctr;
    case 'cpc':
      return totals.cpc;
    case 'cpm':
      return totals.cpm;
    case 'cost_per_conversion':
      return totals.costPerConversion;
    default:
      return null;
  }
}

/** Metrics the comparison table always shows, in reading order. */
export const COMPARISON_ORDER: ReportMetric[] = [
  'spend',
  'impressions',
  'clicks',
  'ctr',
  'cpc',
  'cpm',
  'conversions',
  'cost_per_conversion',
];

/** Columns of the breakdown table, in reading order. */
export const BREAKDOWN_COLUMNS: ReportMetric[] = [
  'spend',
  'impressions',
  'clicks',
  'ctr',
  'cpc',
  'conversions',
  'cost_per_conversion',
];

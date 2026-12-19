import { readMetric, metricSpec } from './metrics';
import { round } from './aggregate';
import type {
  ComparisonCoverage,
  ComparisonEntry,
  Direction,
  Judgement,
  MetricTotals,
  ReportMetric,
} from './types';

/**
 * Only efficiency rates carry a verdict. Volume metrics are measurements: more
 * spend, more impressions or more conversions is a fact about the period, not a
 * win, and calling a spend rise "better" quietly endorses it.
 */
const JUDGEABLE: ReadonlySet<ReportMetric> = new Set<ReportMetric>([
  'ctr',
  'cpc',
  'cpm',
  'cost_per_conversion',
]);

export interface CompareOptions {
  /** False when the previous window holds no metric rows at all. */
  previousHasData: boolean;
  /** False when the current window holds no metric rows at all. */
  currentHasData?: boolean;
}

function coverageOf(
  now: number | null,
  before: number | null,
  options: CompareOptions,
): ComparisonCoverage {
  // Row presence decides the first two cases: an empty window is a different
  // problem from a metric that was never recorded inside a window with rows.
  if (!(options.currentHasData ?? true)) return 'no-current-data';
  if (!options.previousHasData) return 'no-previous-data';
  if (now === null || before === null) return 'metric-missing';
  return 'comparable';
}

/**
 * Honest comparison. A change is reported only when both windows measured the
 * same metric; a missing window, a missing metric and a zero denominator all
 * say "no comparison" instead of inventing a number.
 */
export function compareMetric(
  key: ReportMetric,
  current: MetricTotals,
  previous: MetricTotals,
  options: CompareOptions = { previousHasData: true },
): ComparisonEntry {
  const spec = metricSpec(key);
  const now = readMetric(current, key);
  const before = readMetric(previous, key);
  const coverage = coverageOf(now, before, options);
  const comparable = coverage === 'comparable';

  const delta =
    comparable && now !== null && before !== null ? round(now - before, spec.decimals + 2) : null;
  const deltaPct =
    comparable && now !== null && before !== null && before !== 0
      ? round(((now - before) / Math.abs(before)) * 100, 1)
      : null;

  let direction: Direction = 'flat';
  if (delta !== null) {
    if (delta > 0) direction = 'up';
    else if (delta < 0) direction = 'down';
  }

  const judgeable = JUDGEABLE.has(key);
  let better: Judgement = 'unknown';
  if (delta !== null && judgeable) {
    if (delta === 0) better = 'flat';
    else if (spec.lowerIsBetter) better = delta < 0 ? 'better' : 'worse';
    else better = delta > 0 ? 'better' : 'worse';
  } else if (delta === 0) {
    better = 'flat';
  }

  return {
    key,
    label: spec.label,
    kind: spec.kind,
    lowerIsBetter: spec.lowerIsBetter,
    judgeable,
    coverage,
    current: now,
    // The earlier value is only reported when the comparison is real; printing
    // 0.00 for a window that holds no rows would read as a measured zero.
    previous: comparable ? before : null,
    delta,
    deltaPct,
    direction,
    better,
  };
}

export function compareTotals(
  current: MetricTotals,
  previous: MetricTotals,
  order: ReportMetric[],
  options: CompareOptions = { previousHasData: true },
): ComparisonEntry[] {
  return order.map((key) => compareMetric(key, current, previous, options));
}

export function judgementLabel(judgement: Judgement): string {
  switch (judgement) {
    case 'better':
      return 'أفضل';
    case 'worse':
      return 'أسوأ';
    case 'flat':
      return 'بدون تغيير';
    default:
      return '—';
  }
}

/**
 * One label for the verdict column, on the screen and in both files. It says
 * why there is no verdict before it says anything about direction.
 */
export function verdictLabel(entry: ComparisonEntry): string {
  switch (entry.coverage) {
    case 'no-previous-data':
      return 'لا بيانات سابقة';
    case 'no-current-data':
      return 'لا بيانات حالية';
    case 'metric-missing':
      return 'بيانات ناقصة';
    default:
      break;
  }
  if (!entry.judgeable) return 'قياس فقط';
  return judgementLabel(entry.better);
}

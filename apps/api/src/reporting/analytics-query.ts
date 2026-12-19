import { BadRequestException } from '@nestjs/common';
import { BREAKDOWN_COLUMNS, COMPARISON_ORDER, isReportMetric } from '@raqeem/reporting';
import type { BreakdownLevel, ReportMetric, ReportQuery } from '@raqeem/reporting';

const LEVELS: BreakdownLevel[] = ['day', 'campaign', 'ad_group'];
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A range wider than this is a different report; the page and the export cap it here. */
export const MAX_RANGE_DAYS = 400;

export function todayInRiyadh(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function shiftDays(day: string, days: number): string {
  const stamp = Date.parse(`${day}T00:00:00Z`);
  return new Date(stamp + days * 86_400_000).toISOString().slice(0, 10);
}

function dayCount(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

function readOne(raw: unknown): string | undefined {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0];
  return undefined;
}

/**
 * Query strings are the contract between the screen, the export link and the
 * API, so they are validated once, here, and a bad value is a 400 rather than a
 * silently different report.
 */
export function parseAnalyticsQuery(raw: Record<string, unknown>): ReportQuery {
  const to = readOne(raw.to) ?? todayInRiyadh();
  const from = readOne(raw.from) ?? shiftDays(to, -29);

  if (!ISO_DAY.test(from) || !ISO_DAY.test(to)) {
    throw new BadRequestException('from and to must be dates in YYYY-MM-DD form');
  }
  const days = dayCount(from, to);
  if (!Number.isFinite(days) || days < 1) {
    throw new BadRequestException('from must not be after to');
  }
  if (days > MAX_RANGE_DAYS) {
    throw new BadRequestException(`the range is ${days} days; the maximum is ${MAX_RANGE_DAYS}`);
  }

  const levelRaw = readOne(raw.level) ?? 'campaign';
  const level = LEVELS.includes(levelRaw as BreakdownLevel) ? (levelRaw as BreakdownLevel) : null;
  if (!level) throw new BadRequestException(`level must be one of ${LEVELS.join(', ')}`);

  const sortRaw = readOne(raw.sort) ?? 'spend';
  const sort: ReportMetric = isReportMetric(sortRaw) ? sortRaw : 'spend';

  const dirRaw = readOne(raw.dir) ?? 'desc';
  const dir = dirRaw === 'asc' ? 'asc' : 'desc';

  const metricRaw = readOne(raw.metric) ?? 'spend';
  const trendMetric: ReportMetric = isReportMetric(metricRaw) ? metricRaw : 'spend';

  // Reject a sort on a column the breakdown table does not show: it would look
  // like the table is ordered at random.
  const sortable: ReportMetric[] = ['spend', ...BREAKDOWN_COLUMNS, 'reach', 'frequency', 'video_views'];
  if (!sortable.includes(sort)) {
    throw new BadRequestException(`sort must be one of ${[...new Set(sortable)].join(', ')}`);
  }

  return { from, to, level, sort, dir, trendMetric };
}

export const COMPARISON_METRICS = COMPARISON_ORDER;

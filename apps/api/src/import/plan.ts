import { createHash } from 'node:crypto';
import { detectLayout, METRIC_FIELDS, type ColumnLayout, type FieldName } from './columns';
import { parseCsv } from './csv';

export interface ImportRow {
  /** Line in the original file, so a rejection can be found in a text editor. */
  line: number;
  /** The day the metrics belong to, as YYYY-MM-DD in UTC. */
  day: string;
  campaignId: string;
  campaignName: string;
  /** Set only when the file is an ad-group file: the group this row belongs to. */
  adGroupId: string | null;
  adGroupName: string | null;
  metrics: Partial<Record<FieldName, number>>;
}

export interface RejectedRow {
  line: number;
  reason: string;
  raw: string;
}

export interface ImportPlan {
  layout: ColumnLayout;
  currency: string | null;
  /** One grain per file, decided once: a file is either campaign or ad-group. */
  grain: 'campaign' | 'ad_group';
  rows: ImportRow[];
  rejected: RejectedRow[];
  totalRows: number;
}

/** A metric that may be added up across rows. Reach and frequency may not. */
const ADDITIVE: FieldName[] = ['spend', 'impressions', 'clicks', 'conversions', 'videoViews'];

/** A stable ad-group id from its campaign and name, so a re-import lands on the same row. */
export function adGroupIdFor(campaignId: string, name: string): string {
  const digest = createHash('sha1').update(`${campaignId}|${name.trim().toLowerCase()}`).digest('hex').slice(0, 12);
  return `imp_adg_${digest}`;
}

/**
 * The campaign rows an ad-group file is allowed to write: the sum of that
 * file's own group rows for the same campaign-day, additive metrics only. A
 * summed reach would be a number nobody measured, so reach and frequency stay
 * at the group grain where the file states them.
 */
export function campaignTotals(rows: ImportRow[]): ImportRow[] {
  const byKey = new Map<string, ImportRow>();
  for (const row of rows) {
    const key = `${row.campaignId}|${row.day}`;
    const target = byKey.get(key);
    if (!target) {
      byKey.set(key, {
        line: row.line,
        day: row.day,
        campaignId: row.campaignId,
        campaignName: row.campaignName,
        adGroupId: null,
        adGroupName: null,
        metrics: {},
      });
      const created = byKey.get(key)!;
      for (const field of ADDITIVE) {
        const value = row.metrics[field];
        if (value !== undefined) created.metrics[field] = value;
      }
      continue;
    }
    for (const field of ADDITIVE) {
      const value = row.metrics[field];
      if (value === undefined) continue;
      target.metrics[field] = Number(((target.metrics[field] ?? 0) + value).toFixed(6));
    }
  }
  return [...byKey.values()];
}

/** Strips currency symbols, thousands separators and accounting parentheses. */
export function parseNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  let value = raw.trim();
  if (value === '' || value === '-' || value === '—' || value === '--') return null;
  let negative = false;
  if (/^\(.*\)$/.test(value)) {
    negative = true;
    value = value.slice(1, -1);
  }
  // "1,234.56 SAR", "SAR 1 234,56", "1.234,56" all appear in exports.
  const cleaned = value.replace(/[^\d.,-]/g, '').trim();
  if (cleaned === '') return null;
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalised = cleaned;
  if (lastComma > lastDot) {
    // comma is the decimal separator
    normalised = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    normalised = cleaned.replace(/,/g, '');
  }
  const parsed = Number(normalised);
  if (!Number.isFinite(parsed)) return null;
  return negative ? -parsed : parsed;
}

/** Reads a date cell as a UTC day. Accepts ISO, slash dates and a time suffix. */
export function parseDay(raw: string | undefined): string | null {
  if (!raw) return null;
  const value = raw.trim().replace(/\s+\d{1,2}:\d{2}(:\d{2})?.*$/, '');
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value);
  if (iso) {
    const [, year, month, day] = iso;
    return isoDay(Number(year), Number(month), Number(day));
  }
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(value);
  if (dmy) {
    const [, first, second, year] = dmy;
    const a = Number(first);
    const b = Number(second);
    // Day-first unless the first number cannot be a day.
    if (a > 12 && b <= 12) return isoDay(Number(year), b, a);
    return isoDay(Number(year), b, a);
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function isoDay(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

const CURRENCY_CODES = ['SAR', 'AED', 'EGP', 'USD', 'EUR', 'GBP', 'KWD', 'QAR', 'OMR', 'BHD', 'JOD'];
const CURRENCY_SYMBOLS: Array<[RegExp, string]> = [
  [/ر\.?\s?س|ريال/, 'SAR'],
  [/د\.?\s?إ|درهم/, 'AED'],
  [/ج\.?\s?م|جنيه/, 'EGP'],
  [/\$/, 'USD'],
  [/€/, 'EUR'],
  [/£/, 'GBP'],
];

/** The currency the file states, never assumed: column first, then the cell. */
export function detectCurrency(currencyCell: string | undefined, spendCell: string | undefined): string | null {
  const fromColumn = (currencyCell ?? '').trim().toUpperCase();
  if (CURRENCY_CODES.includes(fromColumn)) return fromColumn;
  const text = `${currencyCell ?? ''} ${spendCell ?? ''}`;
  for (const code of CURRENCY_CODES) {
    if (new RegExp(`\\b${code}\\b`, 'i').test(text)) return code;
  }
  for (const [pattern, code] of CURRENCY_SYMBOLS) {
    if (pattern.test(text)) return code;
  }
  return null;
}

/** A stable campaign id when the export carries only a name. */
export function campaignIdFor(name: string): string {
  const digest = createHash('sha1').update(name.trim().toLowerCase()).digest('hex').slice(0, 12);
  return `imp_${digest}`;
}

/**
 * Turns the file into what we will write, without touching the database: the
 * preview shows exactly this, and the commit applies exactly this.
 */
export function buildPlan(content: string): ImportPlan {
  const table = parseCsv(content);
  const layout = detectLayout(table.headers);
  const rejected: RejectedRow[] = [];
  const rows: ImportRow[] = [];
  let currency: string | null = null;

  const cell = (row: string[], field: FieldName): string | undefined => {
    const index = layout.columns[field];
    return index === undefined ? undefined : row[index];
  };

  // The grain is decided once for the whole file: an ad-group column that holds
  // a value on any row makes this an ad-group file, and then every row must name
  // its group (a blank one is refused rather than silently written at campaign
  // grain).
  const groupColumn = layout.columns.adGroupName;
  const grain: 'campaign' | 'ad_group' =
    groupColumn !== undefined && table.rows.some((row) => (row[groupColumn] ?? '').trim() !== '')
      ? 'ad_group'
      : 'campaign';

  table.rows.forEach((row, index) => {
    const line = table.lineNumbers[index] ?? index + 2;
    const raw = row.join(',');
    const day = parseDay(cell(row, 'date'));
    if (!day) {
      rejected.push({ line, reason: `date "${cell(row, 'date') ?? ''}" is not a date`, raw });
      return;
    }
    const name = (cell(row, 'campaignName') ?? '').trim();
    const idCell = (cell(row, 'campaignId') ?? '').trim();
    if (!name && !idCell) {
      rejected.push({ line, reason: 'no campaign name or campaign id', raw });
      return;
    }
    const metrics: Partial<Record<FieldName, number>> = {};
    let badMetric: string | null = null;
    for (const field of METRIC_FIELDS) {
      const value = parseNumber(cell(row, field));
      if (value === null) {
        if (cell(row, field) !== undefined && (cell(row, field) ?? '').trim() !== '') {
          badMetric = `${field} "${cell(row, field)}" is not a number`;
        }
        continue;
      }
      metrics[field] = value;
    }
    if (badMetric) {
      rejected.push({ line, reason: badMetric, raw });
      return;
    }
    if (metrics.spend === undefined) {
      rejected.push({ line, reason: 'no spend value', raw });
      return;
    }
    const groupName = (cell(row, 'adGroupName') ?? '').trim();
    if (grain === 'ad_group' && groupName === '') {
      rejected.push({ line, reason: 'this is an ad-group file but this row names no ad group', raw });
      return;
    }
    const found = detectCurrency(cell(row, 'currency'), cell(row, 'spend'));
    if (found) currency = found;
    const campaignId = idCell || campaignIdFor(name);
    rows.push({
      line,
      day,
      campaignId,
      campaignName: name || idCell,
      adGroupId: grain === 'ad_group' ? adGroupIdFor(campaignId, groupName) : null,
      adGroupName: grain === 'ad_group' ? groupName : null,
      metrics,
    });
  });

  return { layout, currency, grain, rows, rejected, totalRows: table.rows.length };
}

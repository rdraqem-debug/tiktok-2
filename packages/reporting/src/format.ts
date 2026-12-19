/**
 * Every number the report prints goes through here, so the screen, the workbook
 * and the PDF cannot disagree about a value or a currency.
 *
 * Digits are Latin, matching the rest of the app (`.tabular` renders Latin
 * digits in an isolated LTR span); the currency label is Arabic.
 */

const SYMBOLS: Record<string, string> = {
  SAR: 'ر.س',
  AED: 'د.إ',
  EGP: 'ج.م',
  KWD: 'د.ك',
  QAR: 'ر.ق',
  OMR: 'ر.ع',
  BHD: 'د.ب',
  JOD: 'د.أ',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

export function currencySymbol(currency: string | null | undefined): string {
  if (!currency) return '';
  const code = currency.trim().toUpperCase();
  return SYMBOLS[code] ?? code;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function formatNumber(value: number | null | undefined, decimals = 0): string {
  if (!isFiniteNumber(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatMoney(
  value: number | null | undefined,
  currency: string | null | undefined,
  decimals = 2,
): string {
  if (!isFiniteNumber(value)) return '—';
  const amount = formatNumber(value, decimals);
  const symbol = currencySymbol(currency);
  return symbol ? `${amount} ${symbol}` : amount;
}

/** `value` is already in percent units (12.34 means 12.34%). */
export function formatPercent(value: number | null | undefined, decimals = 2): string {
  if (!isFiniteNumber(value)) return '—';
  return `${formatNumber(value, decimals)}%`;
}

export function formatRatio(value: number | null | undefined, decimals = 2): string {
  return formatNumber(value, decimals);
}

/** Signed percentage change, for the comparison column. */
export function formatDeltaPct(value: number | null | undefined, decimals = 1): string {
  if (!isFiniteNumber(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatNumber(value, decimals)}%`;
}

export function formatDay(day: string): string {
  // The API stores calendar days as YYYY-MM-DD; print them the same way so a
  // value in a downloaded file matches the value on the screen.
  return day;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}`;
}

/** Excel number formats, kept next to the text formatters so both agree. */
export function excelNumberFormat(kind: 'money' | 'count' | 'percent' | 'ratio', currency?: string): string {
  const symbol = currencySymbol(currency);
  switch (kind) {
    case 'money':
      return symbol ? `#,##0.00" ${symbol}"` : '#,##0.00';
    case 'count':
      return '#,##0';
    case 'percent':
      return '0.00"%"';
    default:
      return '0.00';
  }
}

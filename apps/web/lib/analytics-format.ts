/**
 * The screen prints numbers the same way the API's files do: Latin digits, the
 * currency label from the data, and an em dash wherever a value is missing.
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

export function formatNumber(value: number | null | undefined, decimals = 0): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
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
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const amount = formatNumber(value, decimals);
  const symbol = currencySymbol(currency);
  return symbol ? `${amount} ${symbol}` : amount;
}

export function formatPercent(value: number | null | undefined, decimals = 2): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${formatNumber(value, decimals)}%`;
}

export function formatSignedPercent(value: number | null | undefined, decimals = 1): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${formatNumber(value, decimals)}%`;
}

export function formatMetric(
  value: number | null | undefined,
  kind: 'money' | 'count' | 'percent' | 'ratio',
  currency: string,
  decimals: number,
): string {
  if (kind === 'money') return formatMoney(value, currency, decimals);
  if (kind === 'percent') return formatPercent(value, decimals);
  return formatNumber(value, decimals);
}

export function formatShortDay(day: string): string {
  // 2026-12-18 -> 12-18, which is enough on a dense chart axis.
  return day.length === 10 ? day.slice(5) : day;
}

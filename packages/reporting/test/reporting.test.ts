import { describe, expect, it } from 'vitest';
import {
  buildBreakdown,
  buildRange,
  compareTotals,
  countEmptyRows,
  formatDeltaPct,
  formatMoney,
  formatPercent,
  previousRange,
  sortBreakdown,
  splitBidiRuns,
  totalsFromValues,
  verdictLabel,
  visualRuns,
} from '../src';

describe('totals', () => {
  it('computes ratios from summed counters, not from an average of daily ratios', () => {
    // Day 1: 1000 impressions, 100 clicks (10%). Day 2: 9000 impressions, 90 clicks (1%).
    // The period CTR is 190/10000 = 1.9%, not the 5.5% an average of days would give.
    const totals = totalsFromValues({
      spend: 100,
      impressions: 10_000,
      clicks: 190,
      conversions: 10,
    });
    expect(totals.ctr).toBe(1.9);
    expect(totals.cpc).toBe(0.53);
    expect(totals.cpm).toBe(10);
    expect(totals.costPerConversion).toBe(10);
  });

  it('keeps a missing optional metric missing instead of inventing a zero', () => {
    const totals = totalsFromValues({ spend: 50, impressions: 0, clicks: 0, conversions: 0 });
    expect(totals.reach).toBeNull();
    expect(totals.frequency).toBeNull();
    expect(totals.videoViews).toBeNull();
  });

  it('leaves a rate undefined when its denominator is zero', () => {
    const totals = totalsFromValues({ spend: 50, impressions: 0, clicks: 0, conversions: 0 });
    expect(totals.ctr).toBeNull();
    expect(totals.cpc).toBeNull();
    expect(totals.cpm).toBeNull();
    expect(totals.costPerConversion).toBeNull();
  });
});

describe('ranges', () => {
  it('counts both ends of the window', () => {
    expect(buildRange('2026-12-01', '2026-12-01').days).toBe(1);
    expect(buildRange('2026-12-01', '2026-12-07').days).toBe(7);
  });

  it('puts the previous window immediately before the current one, same length', () => {
    const current = buildRange('2026-12-11', '2026-12-18');
    const previous = previousRange(current);
    expect(previous.days).toBe(8);
    expect(previous.to).toBe('2026-12-10');
    expect(previous.from).toBe('2026-12-03');
  });
});

describe('comparison', () => {
  it('shows no percentage when the previous period measured zero', () => {
    const current = totalsFromValues({ spend: 500, impressions: 1000, clicks: 50, conversions: 5 });
    const previous = totalsFromValues({ spend: 0, impressions: 0, clicks: 0, conversions: 0 });
    const [spend] = compareTotals(current, previous, ['spend']);
    expect(spend?.coverage).toBe('comparable');
    expect(spend?.current).toBe(500);
    expect(spend?.delta).toBe(500);
    expect(spend?.deltaPct).toBeNull();
    expect(spend?.direction).toBe('up');
    // Spend is a measurement, not a win.
    expect(spend?.judgeable).toBe(false);
    expect(spend?.better).toBe('unknown');
    expect(verdictLabel(spend!)).toBe('قياس فقط');
  });

  it('reports no comparison at all when the earlier window holds no rows', () => {
    const current = totalsFromValues({ spend: 500, impressions: 1000, clicks: 50, conversions: 5 });
    const empty = totalsFromValues({});
    const entries = compareTotals(current, empty, ['spend', 'cpc'], { previousHasData: false });
    for (const entry of entries) {
      expect(entry.coverage).toBe('no-previous-data');
      expect(entry.delta).toBeNull();
      expect(entry.deltaPct).toBeNull();
      expect(entry.better).toBe('unknown');
      expect(verdictLabel(entry)).toBe('لا بيانات سابقة');
    }
  });

  it('separates a missing metric from a measured zero', () => {
    const current = totalsFromValues({ spend: 500, impressions: 1000, clicks: 50, conversions: 5 });
    const previous = totalsFromValues({ spend: 400, impressions: 900, clicks: 40, conversions: 4 });
    const [reach] = compareTotals(current, previous, ['reach']);
    expect(reach?.coverage).toBe('metric-missing');
    expect(reach?.previous).toBeNull();
    expect(verdictLabel(reach!)).toBe('بيانات ناقصة');
  });

  it('treats a rise in cost per click as worse and a fall as better', () => {
    const previous = totalsFromValues({ spend: 100, impressions: 10_000, clicks: 100, conversions: 10 });
    const current = totalsFromValues({ spend: 200, impressions: 10_000, clicks: 100, conversions: 10 });
    const cpc = compareTotals(current, previous, ['cpc'])[0];
    expect(cpc?.current).toBe(2);
    expect(cpc?.previous).toBe(1);
    expect(cpc?.deltaPct).toBe(100);
    expect(cpc?.better).toBe('worse');

    const better = compareTotals(previous, current, ['cpc'])[0];
    expect(better?.better).toBe('better');
    expect(better?.direction).toBe('down');
  });

  it('reports a flat metric as flat, not as a zero-percent improvement', () => {
    const totals = totalsFromValues({ spend: 10, impressions: 100, clicks: 5, conversions: 1 });
    const [entry] = compareTotals(totals, totals, ['clicks']);
    expect(entry?.delta).toBe(0);
    expect(entry?.deltaPct).toBe(0);
    expect(entry?.better).toBe('flat');
  });

  it('gives a verdict only to efficiency rates', () => {
    const previous = totalsFromValues({ spend: 100, impressions: 10_000, clicks: 100, conversions: 10 });
    const current = totalsFromValues({ spend: 200, impressions: 20_000, clicks: 100, conversions: 10 });
    const entries = compareTotals(current, previous, ['spend', 'impressions', 'ctr', 'cpc']);
    expect(entries.map((entry) => entry.judgeable)).toEqual([false, false, true, true]);
    expect(verdictLabel(entries[0]!)).toBe('قياس فقط');
    expect(verdictLabel(entries[2]!)).toBe('أسوأ');
    expect(verdictLabel(entries[3]!)).toBe('أسوأ');
  });
});

describe('breakdown', () => {
  const rows = [
    { key: 'a', name: 'أ', values: { spend: 300, impressions: 1000, clicks: 10, conversions: 1 }, hasData: true },
    { key: 'b', name: 'ب', values: { spend: 100, impressions: 500, clicks: 5, conversions: 0 }, hasData: true },
    { key: 'c', name: 'ج', values: {}, hasData: false },
  ];

  it('computes the share of spend from the period total', () => {
    const built = buildBreakdown(rows, 400);
    expect(built.find((row) => row.key === 'a')?.shareOfSpend).toBe(0.75);
    expect(built.find((row) => row.key === 'c')?.shareOfSpend).toBe(0);
  });

  it('counts rows that exist with no metrics behind them', () => {
    expect(countEmptyRows(buildBreakdown(rows, 400))).toBe(1);
  });

  it('sorts descending by the chosen metric and keeps empty rows at the bottom', () => {
    const sorted = sortBreakdown(buildBreakdown(rows, 400), 'spend', 'desc');
    expect(sorted.map((row) => row.key)).toEqual(['a', 'b', 'c']);
    const ascending = sortBreakdown(buildBreakdown(rows, 400), 'spend', 'asc');
    expect(ascending.map((row) => row.key)).toEqual(['b', 'a', 'c']);
  });
});

describe('right-to-left text runs', () => {
  it('splits a mixed line into one run per word and keeps each word whole', () => {
    const runs = splitBidiRuns('الإنفاق 12,345.67 ر.س');
    expect(runs.map((run) => run.text)).toEqual(['الإنفاق', '12,345.67', 'ر.س']);
    expect(runs.map((run) => run.rtl)).toEqual([true, false, true]);
    expect(runs.map((run) => run.spaceBefore)).toEqual([false, true, true]);
  });

  it('paints the first logical word at the right edge, so a number leads its currency', () => {
    const visual = visualRuns('12,345.67 ر.س');
    expect(visual[0]?.text).toBe('12,345.67');
    expect(visual[1]?.text).toBe('ر.س');
  });

  it('mirrors brackets inside a right-to-left word', () => {
    const visual = visualRuns('(حساب تجريبي)');
    expect(visual[0]?.text).toBe(')حساب');
    expect(visual[1]?.text).toBe('تجريبي(');
  });

  it('keeps a Latin-only string left to right', () => {
    const runs = visualRuns('Raqeem — Jeddah');
    expect(runs.map((run) => run.rtl)).toEqual([false, false, false]);
    expect(runs.map((run) => run.text).join(' ')).toBe('Raqeem — Jeddah');
  });
});

describe('formatting', () => {
  it('prints money with the currency from the data', () => {
    expect(formatMoney(12_345.678, 'SAR')).toBe('12,345.68 ر.س');
    expect(formatMoney(1200, 'AED')).toBe('1,200.00 د.إ');
    expect(formatMoney(null, 'SAR')).toBe('—');
  });

  it('prints a signed percentage change and an unknown change as a dash', () => {
    expect(formatDeltaPct(12.34)).toBe('+12.3%');
    expect(formatDeltaPct(-4)).toBe('-4.0%');
    expect(formatDeltaPct(null)).toBe('—');
  });

  it('prints ratios and percentages with a fixed number of decimals', () => {
    expect(formatPercent(1.9)).toBe('1.90%');
    expect(formatPercent(null)).toBe('—');
  });
});

import { describe, expect, it } from 'vitest';
import { detectLayout } from '../src/import/columns';
import { parseCsv } from '../src/import/csv';
import { buildPlan, detectCurrency, parseDay, parseNumber } from '../src/import/plan';

/**
 * The importer is judged on real exports: a header it has never seen, a BOM,
 * quoted campaign names with commas, thousands separators, a currency column,
 * and rows that must be refused instead of guessed.
 */
const SAMPLE = [
  '\ufeffDate,Campaign name,Campaign ID,Spend,Currency,Impressions,Clicks (all),Conversions,Reach,Frequency,Some new column',
  '2026-12-01,"Raqeem — Riyadh, winter",1780000000000000001,"1,234.50",SAR,120000,3400,52,88000,1.36,whatever',
  '2026-12-01,Raqeem — Jeddah,1780000000000000002,"980.25",SAR,90000,2100,31,70000,1.29,x',
  'not-a-date,Raqeem — Jeddah,1780000000000000002,10,SAR,1,1,1,1,1,x',
  '2026-12-02,Raqeem — Riyadh,1780000000000000001,"oops",SAR,1,1,1,1,1,x',
].join('\n');

describe('csv reader', () => {
  it('keeps quoted commas, drops the BOM and tracks line numbers', () => {
    const table = parseCsv(SAMPLE);
    expect(table.headers[0]).toBe('Date');
    expect(table.rows).toHaveLength(4);
    expect(table.rows[0]?.[1]).toBe('Raqeem — Riyadh, winter');
    expect(table.lineNumbers[0]).toBe(2);
  });
});

describe('column detection', () => {
  it('maps what it knows and lists what it does not, whatever the order', () => {
    const layout = detectLayout(parseCsv(SAMPLE).headers);
    expect(layout.columns.date).toBe(0);
    expect(layout.columns.campaignName).toBe(1);
    expect(layout.columns.campaignId).toBe(2);
    expect(layout.columns.spend).toBe(3);
    expect(layout.columns.currency).toBe(4);
    expect(layout.columns.clicks).toBe(6);
    expect(layout.ignored).toContain('Some new column');
    expect(layout.missing).toEqual([]);
  });

  it('reports the required columns a file does not have', () => {
    const layout = detectLayout(['Impressions', 'Clicks', 'Reach']);
    expect(layout.missing).toContain('date');
    expect(layout.missing).toContain('spend');
    expect(layout.missing).toContain('campaign name or campaign id');
  });
});

describe('value parsing', () => {
  it('reads money the way exports write it', () => {
    expect(parseNumber('1,234.50')).toBe(1234.5);
    expect(parseNumber('SAR 1 234,56')).toBe(1234.56);
    expect(parseNumber('(120.00)')).toBe(-120);
    expect(parseNumber('—')).toBeNull();
    expect(parseNumber('oops')).toBeNull();
  });

  it('reads dates as UTC days', () => {
    expect(parseDay('2026-12-01')).toBe('2026-12-01');
    expect(parseDay('01/12/2026')).toBe('2026-12-01');
    expect(parseDay('2026-12-01 00:00:00')).toBe('2026-12-01');
    expect(parseDay('nope')).toBeNull();
  });

  it('takes the currency from the file and never assumes one', () => {
    expect(detectCurrency('SAR', '1,234.50')).toBe('SAR');
    expect(detectCurrency('', '1,234.50 ر.س')).toBe('SAR');
    expect(detectCurrency('', '1,234.50')).toBeNull();
  });
});

describe('import plan', () => {
  it('accepts the good rows and refuses the bad ones with a reason', () => {
    const plan = buildPlan(SAMPLE);
    expect(plan.rows).toHaveLength(2);
    expect(plan.rejected).toHaveLength(2);
    expect(plan.rows[0]?.metrics.spend).toBe(1234.5);
    expect(plan.rows[0]?.metrics.clicks).toBe(3400);
    expect(plan.rows[0]?.day).toBe('2026-12-01');
    expect(plan.currency).toBe('SAR');
    expect(plan.rejected[0]?.reason).toMatch(/not a date/);
    expect(plan.rejected[1]?.reason).toMatch(/spend/);
  });

  it('derives a stable campaign id when the export has only names', () => {
    const withoutIds = ['Date,Campaign name,Spend', '2026-12-01,Winter promo,10'].join('\n');
    const first = buildPlan(withoutIds).rows[0]?.campaignId;
    const second = buildPlan(withoutIds).rows[0]?.campaignId;
    expect(first).toMatch(/^imp_[0-9a-f]{12}$/);
    expect(first).toBe(second);
  });
});

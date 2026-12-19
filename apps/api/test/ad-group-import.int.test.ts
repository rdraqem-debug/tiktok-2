import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createDb, runMigrations, type DbHandle } from '@raqeem/db';
import { ImportService } from '../src/import/import.service';
import { AnalyticsService } from '../src/reporting/analytics.service';
import { startTestDatabase, type TestDatabase } from './helpers/db';

/**
 * The nine cases in docs/ad-group-import-acceptance.md, against a real Postgres
 * with the real migrations and the real reader. Each case runs on its own
 * campaign and its own days, so one case cannot answer another's question.
 */

let database: TestDatabase;
let handle: DbHandle;
let importer: ImportService;
let analytics: AnalyticsService;
let accountId: string;

const NAME = ['Date', 'Campaign name', 'Campaign ID'];
const GROUP = [...NAME, 'Ad group name'];

function file(head: string[], rows: Array<Array<string | number>>): string {
  return [head.join(','), ...rows.map((row) => row.join(','))].join('\n');
}

async function importFile(name: string, content: string) {
  return importer.commit(accountId, name, content, 'user:acceptance@raqeem.sa');
}

async function snapshotCount(entity: 'campaign' | 'ad_group', campaignId: string): Promise<number> {
  const rows =
    entity === 'campaign'
      ? await handle.sql`
          select count(*)::int as n from metric_snapshots
          where ad_account_id = ${accountId} and entity_type = 'campaign' and entity_id = ${campaignId}
        `
      : await handle.sql`
          select count(*)::int as n from metric_snapshots m
          join ad_groups g on g.id = m.entity_id
          where m.ad_account_id = ${accountId} and m.entity_type = 'ad_group' and g.campaign_id = ${campaignId}
        `;
  return Number(rows[0]?.n ?? 0);
}

async function sum(entity: 'campaign' | 'ad_group', campaignId: string, metric: string): Promise<number> {
  const rows =
    entity === 'campaign'
      ? await handle.sql`
          select coalesce(sum(value), 0)::float as total from metric_snapshots
          where ad_account_id = ${accountId} and entity_type = 'campaign'
            and entity_id = ${campaignId} and metric = ${metric}
        `
      : await handle.sql`
          select coalesce(sum(m.value), 0)::float as total from metric_snapshots m
          join ad_groups g on g.id = m.entity_id
          where m.ad_account_id = ${accountId} and m.entity_type = 'ad_group'
            and g.campaign_id = ${campaignId} and m.metric = ${metric}
        `;
  return Number(rows[0]?.total ?? 0);
}

async function byDay(campaignId: string, metric: string): Promise<Record<string, number>> {
  const rows = await handle.sql`
    select to_char(captured_at at time zone 'UTC', 'YYYY-MM-DD') as day, sum(value)::float as total
    from metric_snapshots
    where ad_account_id = ${accountId} and entity_type = 'campaign'
      and entity_id = ${campaignId} and metric = ${metric}
    group by 1 order by 1
  `;
  return Object.fromEntries(rows.map((row) => [String(row.day), Number(row.total ?? 0)]));
}

async function report(from: string, to: string, level: 'campaign' | 'ad_group' = 'campaign') {
  return analytics.model(accountId, { from, to, level, sort: 'spend', dir: 'desc', trendMetric: 'spend' });
}

beforeAll(async () => {
  database = await startTestDatabase();
  await runMigrations(database.url);
  handle = createDb(database.url, { max: 4 });
  importer = new ImportService(handle.db);
  analytics = new AnalyticsService(handle.db);
  accountId = `acct_${randomUUID().slice(0, 8)}`;
  await handle.sql`
    insert into ad_accounts (id, tiktok_advertiser_id, name, currency, timezone)
    values (${accountId}, ${`9${Date.now()}`}, 'Acceptance account', 'SAR', 'UTC')
  `;
}, 180_000);

afterAll(async () => {
  await handle?.close();
  await database?.stop();
});

describe('case 1 / AC-1, AC-2, AC-8: an ad-group file writes one grain, and its campaign rows are its own sum', () => {
  it('writes group rows plus campaign rows equal to the per-day sum', async () => {
    const campaignId = '1789000000000000091';
    const content = file([...GROUP, 'Spend', 'Clicks'], [
      ['2026-12-01', 'C1', campaignId, 'G1', 10, 100],
      ['2026-12-01', 'C1', campaignId, 'G2', 20, 200],
      ['2026-12-02', 'C1', campaignId, 'G1', 30, 300],
      ['2026-12-02', 'C1', campaignId, 'G2', 40, 400],
    ]);

    const preview = importer.preview('ad-group-c1.csv', content);
    expect(preview.grain).toBe('ad_group');
    expect(preview.accepted).toBe(4);

    const result = await importFile('ad-group-c1.csv', content);
    expect(result.grain).toBe('ad_group');
    expect(result.rowsImported).toBe(4);
    expect(result.rowsRejected).toBe(0);
    expect(result.adGroupsCreated).toBe(2);

    // 4 group rows x 2 metrics.
    expect(await snapshotCount('ad_group', campaignId)).toBe(8);
    // 2 days x 2 metrics, each the sum of that day's groups.
    expect(await snapshotCount('campaign', campaignId)).toBe(4);
    expect(await byDay(campaignId, 'spend')).toEqual({ '2026-12-01': 30, '2026-12-02': 70 });
    expect(await byDay(campaignId, 'clicks')).toEqual({ '2026-12-01': 300, '2026-12-02': 700 });

    const model = await report('2026-12-01', '2026-12-02');
    expect(model.totals.spend).toBe(100);
    expect(model.totals.clicks).toBe(1000);

    const groups = await report('2026-12-01', '2026-12-02', 'ad_group');
    expect(groups.breakdown.map((row) => row.name).sort()).toEqual(['G1', 'G2']);
    expect(groups.breakdown.every((row) => row.hasData)).toBe(true);
    expect(groups.breakdown.find((row) => row.name === 'G1')?.totals.spend).toBe(40);
    expect(groups.breakdown.find((row) => row.name === 'G2')?.totals.spend).toBe(60);
  });
});

describe('case 2 / AC-3: overlapping exports are counted once, per day, at one grain', () => {
  it('keeps the campaign export for its own days and the group export for the rest', async () => {
    const campaignId = '1789000000000000092';
    const campaignDays = ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15'];
    await importFile(
      'campaign-c2.csv',
      file([...NAME, 'Spend'], campaignDays.map((day) => [day, 'C2', campaignId, 100])),
    );

    const groupDays = [...campaignDays, '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
    await importFile(
      'ad-group-c2.csv',
      file([...GROUP, 'Spend'], groupDays.map((day) => [day, 'C2', campaignId, 'G1', 10])),
    );

    // 01-05 stay the campaign export's own numbers, 06-10 come from the groups.
    const days = await byDay(campaignId, 'spend');
    expect(days['2026-12-11']).toBe(100);
    expect(days['2026-12-15']).toBe(100);
    expect(days['2026-12-16']).toBe(10);
    expect(days['2026-12-20']).toBe(10);

    const model = await report('2026-12-11', '2026-12-20');
    expect(model.totals.spend).toBe(550);
  });
});

describe('case 3 / AC-5: re-importing the same file changes nothing', () => {
  it('leaves the same rows and the same totals', async () => {
    const campaignId = '1789000000000000093';
    const content = file(
      [...GROUP, 'Spend', 'Clicks'],
      [
        ['2026-12-21', 'C3', campaignId, 'G1', 5, 50],
        ['2026-12-22', 'C3', campaignId, 'G1', 5, 50],
      ],
    );

    await importFile('ad-group-c3.csv', content);
    const groupRows = await snapshotCount('ad_group', campaignId);
    const campaignRows = await snapshotCount('campaign', campaignId);
    const spend = await sum('campaign', campaignId, 'spend');

    const second = await importFile('ad-group-c3.csv', content);
    expect(second.rowsImported).toBe(2);
    expect(await snapshotCount('ad_group', campaignId)).toBe(groupRows);
    expect(await snapshotCount('campaign', campaignId)).toBe(campaignRows);
    expect(await sum('campaign', campaignId, 'spend')).toBe(spend);
    expect((await report('2026-12-21', '2026-12-22')).totals.spend).toBe(10);
  });
});

describe('case 4 / AC-4: a thinner file never erases the richer rows', () => {
  it('keeps the campaign export metrics a spend-only group file does not carry', async () => {
    const campaignId = '1789000000000000094';
    await importFile(
      'campaign-c4.csv',
      file([...NAME, 'Spend', 'Impressions', 'Clicks'], [['2026-12-25', 'C4', campaignId, 200, 30_000, 400]]),
    );
    await importFile(
      'ad-group-c4.csv',
      file([...GROUP, 'Spend'], [['2026-12-25', 'C4', campaignId, 'G1', 200]]),
    );

    expect(await sum('campaign', campaignId, 'impressions')).toBe(30_000);
    expect(await sum('campaign', campaignId, 'clicks')).toBe(400);
    expect(await sum('campaign', campaignId, 'spend')).toBe(200);
    expect(await sum('ad_group', campaignId, 'spend')).toBe(200);
  });
});

describe('case 5 / AC-9: a refusal never half-writes and the counts add up', () => {
  it('refuses a row with no ad group and writes the rest', async () => {
    const campaignId = '1789000000000000095';
    const content = file(
      [...GROUP, 'Spend', 'Clicks'],
      [
        ['2026-12-26', 'C5', campaignId, 'G1', 10, 100],
        ['2026-12-26', 'C5', campaignId, '', 20, 200],
      ],
    );

    const preview = importer.preview('ad-group-c5.csv', content);
    expect(preview.accepted).toBe(1);
    expect(preview.rejected).toHaveLength(1);
    expect(preview.rejected[0]?.reason).toMatch(/ad group/i);

    const result = await importFile('ad-group-c5.csv', content);
    expect(result.rowsTotal).toBe(2);
    expect(result.rowsImported).toBe(1);
    expect(result.rowsRejected).toBe(1);
    expect(result.rowsImported + result.rowsRejected).toBe(result.rowsTotal);
    expect(await snapshotCount('ad_group', campaignId)).toBe(2);
    expect(await sum('ad_group', campaignId, 'spend')).toBe(10);
  });
});

describe('case 6 / AC-7: derived ratios are recognised and ignored', () => {
  it('lists CTR and CPC as ignored and stores no ratio rows', async () => {
    const campaignId = '1789000000000000096';
    const content = file(
      [...GROUP, 'Spend', 'Impressions', 'Clicks', 'CTR', 'CPC'],
      [['2026-12-28', 'C6', campaignId, 'G1', 100, 10_000, 200, '2.00', '0.50']],
    );

    const preview = importer.preview('ad-group-c6.csv', content);
    expect(preview.ignored).toContain('CTR');
    expect(preview.ignored).toContain('CPC');
    expect(preview.recognised.map((item) => item.field)).not.toContain('ctr');

    await importFile('ad-group-c6.csv', content);
    const rows = await handle.sql`
      select metric from metric_snapshots
      where ad_account_id = ${accountId} and entity_id = ${campaignId} and metric in ('ctr','cpc','cpm')
    `;
    expect(rows).toHaveLength(0);
    const groupRatios = await handle.sql`
      select m.metric from metric_snapshots m join ad_groups g on g.id = m.entity_id
      where m.ad_account_id = ${accountId} and g.campaign_id = ${campaignId} and m.metric in ('ctr','cpc','cpm')
    `;
    expect(groupRatios).toHaveLength(0);
  });
});

describe('case 7 / AC-6: reach and frequency stay per row and never become a total', () => {
  it('stores them at the group grain and leaves the period totals empty', async () => {
    const campaignId = '1789000000000000097';
    const content = file(
      [...GROUP, 'Spend', 'Impressions', 'Clicks', 'Reach', 'Frequency'],
      [
        ['2026-12-29', 'C7', campaignId, 'G1', 50, 5_000, 100, 4_000, 1.25],
        ['2026-12-29', 'C7', campaignId, 'G2', 50, 5_000, 100, 3_500, 1.43],
      ],
    );
    await importFile('ad-group-c7.csv', content);

    expect(await sum('ad_group', campaignId, 'reach')).toBe(7_500);
    expect(await sum('ad_group', campaignId, 'frequency')).toBeCloseTo(2.68, 2);
    // Three additive metrics summed for the campaign; reach and frequency stay
    // at the group grain, so there is no campaign row for either.
    expect(await snapshotCount('campaign', campaignId)).toBe(3);
    expect(await sum('campaign', campaignId, 'reach')).toBe(0);
    expect(await sum('campaign', campaignId, 'frequency')).toBe(0);

    const model = await report('2026-12-29', '2026-12-29');
    expect(model.totals.spend).toBe(100);
    expect(model.totals.reach).toBeNull();
    expect(model.totals.frequency).toBeNull();
  });
});

describe('cases 8 and 9 / AC-10: a ratio is withheld when the group slice is partial', () => {
  it('marks the campaign-day unsafe for one of two groups and safe for both', async () => {
    const partial = '1789000000000000098';
    const full = '1789000000000000099';

    // The campaign has two groups; the day in question only reports one of them.
    await importFile(
      'ad-group-c8-both.csv',
      file(
        [...GROUP, 'Spend', 'Impressions', 'Clicks', 'Conversions'],
        [
          ['2026-12-30', 'C8', partial, 'G1', 50, 5_000, 100, 10],
          ['2026-12-30', 'C8', partial, 'G2', 50, 5_000, 100, 10],
        ],
      ),
    );
    await importFile(
      'ad-group-c8-one.csv',
      file(
        [...GROUP, 'Spend', 'Impressions', 'Clicks', 'Conversions'],
        [['2026-12-31', 'C8', partial, 'G1', 100, 10_000, 200, 10]],
      ),
    );
    const partialReport = await report('2026-12-31', '2026-12-31');
    expect(partialReport.totals.spend).toBe(100);
    expect(partialReport.totals.clicks).toBe(200);
    expect(partialReport.totals.ctr).toBeNull();
    expect(partialReport.totals.cpc).toBeNull();
    expect(partialReport.totals.costPerConversion).toBeNull();
    expect(partialReport.ratiosAvailable).toBe(false);

    // The same shape with every group named: the ratios are computable again.
    await importFile(
      'ad-group-c9-both.csv',
      file(
        [...GROUP, 'Spend', 'Impressions', 'Clicks', 'Conversions'],
        [
          ['2027-01-01', 'C9', full, 'G1', 100, 10_000, 200, 10],
          ['2027-01-01', 'C9', full, 'G2', 100, 10_000, 200, 10],
        ],
      ),
    );
    const fullReport = await report('2027-01-01', '2027-01-01');
    expect(fullReport.totals.spend).toBe(200);
    expect(fullReport.totals.clicks).toBe(400);
    expect(fullReport.totals.ctr).toBe(2);
    expect(fullReport.totals.cpc).toBe(0.5);
    expect(fullReport.ratiosAvailable).toBe(true);
    expect(partialReport.totals.ctr).not.toBe(fullReport.totals.ctr);
  });
});

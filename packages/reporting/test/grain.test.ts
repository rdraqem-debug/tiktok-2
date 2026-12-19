import { describe, expect, it } from 'vitest';
import { addValues, selectGrain, totalsFromValues } from '../src';
import type { GrainRow } from '../src';

function campaignRow(day: string, campaignId: string, metric: string, value: number): GrainRow {
  return { day, campaignId, metric, value };
}

function groupRow(day: string, campaignId: string, adGroupId: string, metric: string, value: number): GrainRow {
  return { day, campaignId, metric, value, adGroupId };
}

function sum(rows: GrainRow[], metric = 'spend'): number {
  return rows.filter((row) => row.metric === metric).reduce((total, row) => total + row.value, 0);
}

describe('grain precedence is per campaign, day and metric', () => {
  it('counts a campaign total and another campaign group rows on the same day, once each', () => {
    // Campaign A has its own total for 2026-12-01; campaign B only has its two
    // groups for that same day. Both must count, and neither twice.
    const campaignRows = [campaignRow('2026-12-01', 'camp_a', 'spend', 500)];
    const groupRows = [
      groupRow('2026-12-01', 'camp_b', 'camp_b_g1', 'spend', 120),
      groupRow('2026-12-01', 'camp_b', 'camp_b_g2', 'spend', 80),
    ];
    const selection = selectGrain(campaignRows, groupRows);
    expect(sum(selection.rows)).toBe(700);
    expect(selection.level).toBe('mixed');
    expect(selection.rowsFromCampaign).toBe(1);
    expect(selection.rowsFromAdGroup).toBe(1);
    expect([...selection.campaignsFromGroups]).toEqual(['camp_b']);
    expect([...selection.campaignDaysFromGroups]).toEqual(['camp_b|2026-12-01']);
  });

  it('does not hide campaign B when campaign A covers the day', () => {
    const campaignRows = [
      campaignRow('2026-12-01', 'camp_a', 'spend', 500),
      campaignRow('2026-12-02', 'camp_a', 'spend', 500),
    ];
    const groupRows = [groupRow('2026-12-01', 'camp_b', 'camp_b_g1', 'spend', 90)];
    const selection = selectGrain(campaignRows, groupRows);
    // 500 + 500 from A, 90 from B's group; A's day is not re-counted from groups.
    expect(sum(selection.rows)).toBe(1090);
    expect(selection.rows).toHaveLength(3);
  });

  it('takes a metric from the groups only when the campaign row omits that metric', () => {
    const campaignRows = [
      campaignRow('2026-12-01', 'camp_a', 'spend', 300),
      campaignRow('2026-12-01', 'camp_a', 'impressions', 30_000),
    ];
    const groupRows = [
      groupRow('2026-12-01', 'camp_a', 'camp_a_g1', 'spend', 300),
      groupRow('2026-12-01', 'camp_a', 'camp_a_g1', 'clicks', 400),
      groupRow('2026-12-01', 'camp_a', 'camp_a_g1', 'impressions', 30_000),
    ];
    const selection = selectGrain(campaignRows, groupRows);
    expect(sum(selection.rows, 'spend')).toBe(300);
    expect(sum(selection.rows, 'impressions')).toBe(30_000);
    expect(sum(selection.rows, 'clicks')).toBe(400);
    expect(selection.rowsFromAdGroup).toBe(1);
    expect(selection.campaignsFromGroups.has('camp_a')).toBe(true);
  });

  it('counts an overlapping campaign and ad-group export once, not twice', () => {
    const campaignRows = [
      campaignRow('2026-12-01', 'camp_a', 'spend', 100),
      campaignRow('2026-12-02', 'camp_a', 'spend', 100),
    ];
    const groupRows = [
      groupRow('2026-12-01', 'camp_a', 'camp_a_g1', 'spend', 60),
      groupRow('2026-12-01', 'camp_a', 'camp_a_g2', 'spend', 40),
      groupRow('2026-12-02', 'camp_a', 'camp_a_g1', 'spend', 60),
      groupRow('2026-12-02', 'camp_a', 'camp_a_g2', 'spend', 40),
    ];
    const selection = selectGrain(campaignRows, groupRows);
    expect(sum(selection.rows)).toBe(200);
    expect(selection.level).toBe('campaign');
    expect(selection.campaignsFromGroups.size).toBe(0);
  });

  it('reports the grain it used when only one grain exists', () => {
    expect(selectGrain([], [groupRow('2026-12-01', 'camp_b', 'g1', 'spend', 10)]).level).toBe('ad_group');
    expect(selectGrain([campaignRow('2026-12-01', 'camp_a', 'spend', 10)], []).level).toBe('campaign');
    expect(selectGrain([], []).level).toBe('none');
  });

  it('keeps totals equal to the sum of the selected rows', () => {
    const campaignRows = [campaignRow('2026-12-01', 'camp_a', 'spend', 500)];
    const groupRows = [groupRow('2026-12-01', 'camp_b', 'camp_b_g1', 'spend', 120)];
    const selection = selectGrain(campaignRows, groupRows);
    const values: Record<string, number> = {};
    for (const row of selection.rows) addValues(values, { [row.metric]: row.value });
    expect(totalsFromValues(values).spend).toBe(620);
  });
});

describe('ratios never divide different populations', () => {
  it('marks a campaign-day unsafe when one metric comes from the campaign and another from its groups', () => {
    const campaignRows = [
      campaignRow('2026-12-01', 'camp_a', 'spend', 300),
      campaignRow('2026-12-01', 'camp_a', 'impressions', 30_000),
    ];
    const groupRows = [groupRow('2026-12-01', 'camp_a', 'camp_a_g1', 'clicks', 400)];
    const selection = selectGrain(campaignRows, groupRows, {
      expectedGroups: new Map([['camp_a', 1]]),
    });
    expect([...selection.unsafeCampaignDays]).toEqual(['camp_a|2026-12-01']);
    expect(selection.unsafeCampaigns.has('camp_a')).toBe(true);

    const totals = totalsFromValues(
      selection.rows.reduce<Record<string, number>>((sum, row) => {
        sum[row.metric] = (sum[row.metric] ?? 0) + row.value;
        return sum;
      }, {}),
      { ratios: selection.unsafeCampaignDays.size === 0 },
    );
    // The counters are still shown; the ratio across them is not.
    expect(totals.spend).toBe(300);
    expect(totals.clicks).toBe(400);
    expect(totals.cpc).toBeNull();
    expect(totals.ctr).toBeNull();
  });

  it('marks a partial group slice unsafe even when every metric comes from groups', () => {
    const groupRows = [
      groupRow('2026-12-01', 'camp_b', 'camp_b_g1', 'spend', 60),
      groupRow('2026-12-01', 'camp_b', 'camp_b_g1', 'clicks', 12),
    ];
    const partial = selectGrain([], groupRows, { expectedGroups: new Map([['camp_b', 2]]) });
    expect(partial.unsafeCampaignDays.size).toBe(1);

    const complete = selectGrain(
      [],
      [...groupRows, groupRow('2026-12-01', 'camp_b', 'camp_b_g2', 'spend', 40), groupRow('2026-12-01', 'camp_b', 'camp_b_g2', 'clicks', 8)],
      { expectedGroups: new Map([['camp_b', 2]]) },
    );
    expect(complete.unsafeCampaignDays.size).toBe(0);
  });

  it('keeps ratios when every metric of a campaign-day comes from the campaign row', () => {
    const campaignRows = [
      campaignRow('2026-12-01', 'camp_a', 'spend', 300),
      campaignRow('2026-12-01', 'camp_a', 'clicks', 300),
    ];
    const selection = selectGrain(campaignRows, [], { expectedGroups: new Map([['camp_a', 2]]) });
    expect(selection.unsafeCampaignDays.size).toBe(0);
    const totals = totalsFromValues({ spend: 300, clicks: 300 }, { ratios: true });
    expect(totals.cpc).toBe(1);
  });
});

describe('non-additive metrics', () => {
  it('never sums reach or frequency into a total', () => {
    const totals = totalsFromValues({
      spend: 300,
      impressions: 30_000,
      clicks: 300,
      conversions: 30,
      reach: 12_000,
      frequency: 2.5,
    });
    expect(totals.spend).toBe(300);
    expect(totals.reach).toBeNull();
    expect(totals.frequency).toBeNull();
  });

  it('skips them when accumulating rows', () => {
    const target: Record<string, number> = {};
    addValues(target, { spend: 10, impressions: 100, reach: 50, frequency: 2 });
    addValues(target, { spend: 5, impressions: 50, reach: 40, frequency: 2 });
    expect(target.spend).toBe(15);
    expect(target.impressions).toBe(150);
    expect(target.reach).toBeUndefined();
    expect(target.frequency).toBeUndefined();
  });
});

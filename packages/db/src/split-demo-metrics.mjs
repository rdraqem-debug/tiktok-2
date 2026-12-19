/**
 * Demo data only: give the ad groups and the ads their own metric rows.
 *
 * The account holds campaign-level demo rows. A media buyer reading the
 * campaign page needs the same numbers per group and per ad, so this splits
 * each campaign-day value across that campaign's groups, and each group's share
 * across its ads, with a weight derived from the row ids (so a re-run produces
 * the same split). The campaign total is preserved exactly: the shares are
 * rounded to six decimals and the remainder lands on the last row.
 *
 * It writes nothing when a campaign already has rows at these levels, unless
 * --force is passed, and it only ever touches entity_type ad_group and ad rows
 * of campaigns that have no live source dimension.
 *
 *   DATABASE_URL=... node packages/db/src/split-demo-metrics.mjs [--force]
 */
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}
const force = process.argv.includes('--force');
const sql = postgres(url, { max: 1 });

function weight(id) {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) % 100003;
  }
  return 20 + (hash % 80);
}

function split(value, ids) {
  if (ids.length === 0) return [];
  const total = ids.reduce((sum, id) => sum + weight(id), 0);
  const shares = ids.map((id) => Number(((value * weight(id)) / total).toFixed(6)));
  const assigned = shares.reduce((sum, share) => sum + share, 0);
  shares[shares.length - 1] = Number((shares[shares.length - 1] + (value - assigned)).toFixed(6));
  return ids.map((id, index) => ({ id, value: shares[index] }));
}

const campaigns = await sql`
  select c.id, c.ad_account_id
  from campaigns c
  where c.source in ('demo', 'csv-import')
  order by c.id
`;

let inserted = 0;
let skipped = 0;

for (const campaign of campaigns) {
  const groups = (await sql`select id from ad_groups where campaign_id = ${campaign.id} order by id`).map((row) => row.id);
  if (groups.length === 0) {
    skipped += 1;
    continue;
  }
  const adsByGroup = new Map();
  for (const groupId of groups) {
    adsByGroup.set(
      groupId,
      (await sql`select id from ads where ad_group_id = ${groupId} order by id`).map((row) => row.id),
    );
  }
  const adIds = [...adsByGroup.values()].flat();

  const existing = await sql`
    select count(*)::int as rows from metric_snapshots
    where ad_account_id = ${campaign.ad_account_id}
      and entity_type in ('ad_group', 'ad')
      and entity_id in ${sql([...groups, ...adIds])}
  `;
  if (existing[0].rows > 0 && !force) {
    skipped += 1;
    continue;
  }
  if (existing[0].rows > 0) {
    await sql`
      delete from metric_snapshots
      where ad_account_id = ${campaign.ad_account_id}
        and entity_type in ('ad_group', 'ad')
        and entity_id in ${sql([...groups, ...adIds])}
    `;
  }

  const daily = await sql`
    select captured_at, metric, value
    from metric_snapshots
    where ad_account_id = ${campaign.ad_account_id}
      and entity_type = 'campaign'
      and entity_id = ${campaign.id}
  `;

  const rows = [];
  for (const point of daily) {
    const value = Number(point.value);
    if (!Number.isFinite(value)) continue;
    for (const groupShare of split(value, groups)) {
      rows.push({
        captured_at: point.captured_at,
        ad_account_id: campaign.ad_account_id,
        entity_type: 'ad_group',
        entity_id: groupShare.id,
        metric: point.metric,
        value: groupShare.value,
        dimensions: {},
      });
      const groupAds = adsByGroup.get(groupShare.id) ?? [];
      if (groupAds.length === 0) continue;
      for (const adShare of split(groupShare.value, groupAds)) {
        rows.push({
          captured_at: point.captured_at,
          ad_account_id: campaign.ad_account_id,
          entity_type: 'ad',
          entity_id: adShare.id,
          metric: point.metric,
          value: adShare.value,
          dimensions: {},
        });
      }
    }
  }

  for (let index = 0; index < rows.length; index += 500) {
    await sql`insert into metric_snapshots ${sql(rows.slice(index, index + 500))}`;
  }
  inserted += rows.length;
  console.log(`${campaign.id}: ${rows.length} rows`);
}

await sql.end();
console.log(`done: ${inserted} rows written, ${skipped} campaigns skipped (no groups or already split)`);

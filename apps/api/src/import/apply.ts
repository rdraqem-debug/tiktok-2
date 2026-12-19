import { sql } from 'drizzle-orm';
import { newId } from '@raqeem/shared';
import { auditEvents, type Database } from '@raqeem/db';
import { campaignTotals, type ImportPlan } from './plan';

type Row = Record<string, unknown>;

/** drizzle spreads a JS array into parameters, so build the list explicitly. */
function inList(values: string[]) {
  return sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );
}

export interface ApplyResult {
  batchId: string;
  grain: 'campaign' | 'ad_group';
  rowsTotal: number;
  rowsImported: number;
  rowsRejected: number;
  campaignsCreated: number;
  campaignsUpdated: number;
  adGroupsCreated: number;
  metricsWritten: number;
  days: number;
  currency: string | null;
}

const METRIC_NAMES: Record<string, string> = {
  spend: 'spend',
  impressions: 'impressions',
  clicks: 'clicks',
  conversions: 'conversions',
  reach: 'reach',
  frequency: 'frequency',
  videoViews: 'video_views',
};

/**
 * Writes a parsed export into the tables the pages already read. One transaction:
 * a failed import leaves nothing half-written. Re-importing the same file
 * replaces the same day's numbers instead of adding them, so a double import
 * cannot double count.
 */
export async function applyPlan(
  database: Database,
  input: { adAccountId: string; filename: string; plan: ImportPlan; actor: string; requestId?: string },
): Promise<ApplyResult> {
  const { adAccountId, filename, plan, actor } = input;
  const batchId = `impb_${newId('cr').slice(3)}`;
  const campaignIds = [...new Set(plan.rows.map((row) => row.campaignId))];
  const days = [...new Set(plan.rows.map((row) => row.day))].sort();
  // An ad-group file writes its own group rows plus campaign rows that are the
  // sum of those groups. A campaign file writes only campaign rows.
  const groupRows = plan.grain === 'ad_group' ? plan.rows : [];
  const grainRows = plan.grain === 'ad_group' ? campaignTotals(plan.rows) : plan.rows;
  const groupIds = [...new Set(groupRows.map((row) => row.adGroupId).filter((id): id is string => Boolean(id)))];

  return database.transaction(async (tx) => {
    const existing = (await tx.execute(sql`
      select id from campaigns where ad_account_id = ${adAccountId} and id in (${inList(campaignIds)})
    `)) as unknown as Row[];
    const existingIds = new Set(existing.map((row) => String(row.id)));

    const batch = (await tx.execute(sql`
      insert into import_batches (
        id, ad_account_id, filename, source, rows_total, rows_imported, rows_rejected,
        campaigns_touched, currency, columns, status, created_by, created_at, grain
      ) values (
        ${batchId}, ${adAccountId}, ${filename}, 'tiktok-ads-csv',
        ${plan.totalRows}, ${plan.rows.length}, ${plan.rejected.length},
        ${campaignIds.length}, ${plan.currency},
        ${JSON.stringify({ recognised: plan.layout.recognised, ignored: plan.layout.ignored })},
        'applied', ${actor}, now(), ${plan.grain}
      )
      returning id
    `)) as unknown as Row[];

    for (const row of plan.rows) {
      await tx.execute(sql`
        insert into campaigns (id, ad_account_id, name, status, source, synced_at)
        values (${row.campaignId}, ${adAccountId}, ${row.campaignName}, 'ENABLE', 'csv-import', now())
        on conflict (id) do update
          set name = excluded.name, synced_at = now()
      `);
    }

    // The groups a file names are real objects on the account: the report reads
    // their names and targeting from here, not from the metric rows.
    let adGroupsCreated = 0;
    if (groupIds.length > 0) {
      const knownGroups = (await tx.execute(sql`
        select id from ad_groups where ad_account_id = ${adAccountId} and id in (${inList(groupIds)})
      `)) as unknown as Row[];
      const known = new Set(knownGroups.map((row) => String(row.id)));
      const created = new Set<string>();
      for (const row of groupRows) {
        if (!row.adGroupId) continue;
        await tx.execute(sql`
          insert into ad_groups (id, campaign_id, ad_account_id, name, status, synced_at)
          values (${row.adGroupId}, ${row.campaignId}, ${adAccountId}, ${row.adGroupName ?? row.adGroupId}, 'ENABLE', now())
          on conflict (id) do update set
            name = excluded.name,
            campaign_id = excluded.campaign_id,
            ad_account_id = excluded.ad_account_id,
            synced_at = now()
        `);
        if (!known.has(row.adGroupId)) created.add(row.adGroupId);
      }
      adGroupsCreated = created.size;
      await tx.execute(sql`
        update import_batches set ad_groups_touched = ${adGroupsCreated} where id = ${batchId}
      `);
    }

    let metricsWritten = 0;
    const writeRow = async (entityType: 'campaign' | 'ad_group', entityId: string, row: (typeof grainRows)[number]) => {
      const stored = (name: string) => METRIC_NAMES[name] ?? name;
      let names = Object.keys(row.metrics);
      if (names.length === 0) return;
      // A campaign row summed from this file's groups never replaces a campaign
      // row that a campaign-level export wrote for the same day and metric: the
      // export is the fuller source, and the day-level precedence the report
      // relies on only holds while that row stays what the export said.
      if (entityType === 'campaign' && plan.grain === 'ad_group') {
        const kept = (await tx.execute(sql`
          select metric from metric_snapshots
          where ad_account_id = ${adAccountId}
            and entity_type = 'campaign'
            and entity_id = ${entityId}
            and captured_at = ${row.day}::date
            and metric in (${inList(names.map(stored))})
            and coalesce(dimensions->>'grain', 'campaign') <> 'ad_group'
        `)) as unknown as Row[];
        const keep = new Set(kept.map((entry) => String(entry.metric)));
        names = names.filter((name) => !keep.has(stored(name)));
        if (names.length === 0) return;
      }
      // Only the metrics this file actually carries are replaced: a thinner file
      // never erases counters an earlier, richer file wrote for the same day.
      await tx.execute(sql`
        delete from metric_snapshots
        where ad_account_id = ${adAccountId}
          and entity_type = ${entityType}
          and entity_id = ${entityId}
          and captured_at = ${row.day}::date
          and metric in (${inList(names.map(stored))})
      `);
      for (const name of names) {
        const value = row.metrics[name as keyof typeof row.metrics];
        if (value === undefined) continue;
        await tx.execute(sql`
          insert into metric_snapshots (captured_at, ad_account_id, entity_type, entity_id, metric, value, dimensions)
          values (
            ${row.day}::date, ${adAccountId}, ${entityType}, ${entityId},
            ${stored(name)}, ${String(value)},
            ${JSON.stringify({ source: 'tiktok-ads-csv', currency: plan.currency, importBatchId: batchId, grain: plan.grain })}
          )
        `);
        metricsWritten += 1;
      }
    };

    for (const row of groupRows) {
      if (row.adGroupId) await writeRow('ad_group', row.adGroupId, row);
    }
    for (const row of grainRows) {
      await writeRow('campaign', row.campaignId, row);
    }

    for (const rejected of plan.rejected.slice(0, 500)) {
      await tx.execute(sql`
        insert into import_row_errors (id, batch_id, line_number, reason, raw)
        values (${`impe_${newId('cr').slice(3)}`}, ${batchId}, ${rejected.line}, ${rejected.reason}, ${JSON.stringify({ row: rejected.raw.slice(0, 2000) })})
      `);
    }

    await tx.insert(auditEvents).values({
      id: newId('aud'),
      actorType: 'user',
      actorId: actor,
      action: 'import.applied',
      entityType: 'account',
      entityId: adAccountId,
      adAccountId,
      after: {
        batchId,
        filename,
        grain: plan.grain,
        rowsImported: plan.rows.length,
        rowsRejected: plan.rejected.length,
        metricsWritten,
        currency: plan.currency,
      },
      metadata: { requestId: input.requestId ?? null },
      requestId: input.requestId ?? null,
    });

    return {
      batchId: String((batch[0] as Row | undefined)?.id ?? batchId),
      grain: plan.grain,
      rowsTotal: plan.totalRows,
      rowsImported: plan.rows.length,
      rowsRejected: plan.rejected.length,
      campaignsCreated: campaignIds.filter((id) => !existingIds.has(id)).length,
      campaignsUpdated: campaignIds.filter((id) => existingIds.has(id)).length,
      adGroupsCreated,
      metricsWritten,
      days: days.length,
      currency: plan.currency,
    };
  });
}

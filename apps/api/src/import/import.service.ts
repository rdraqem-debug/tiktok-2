import { Inject, Injectable } from '@nestjs/common';
import { ValidationError } from '@raqeem/shared';
import { type Database } from '@raqeem/db';
import { sql } from 'drizzle-orm';
import { DB } from '../common/tokens';
import { applyPlan, type ApplyResult } from './apply';
import { buildPlan, type ImportPlan } from './plan';

type Row = Record<string, unknown>;

/** drizzle spreads a JS array into parameters, so build the list explicitly. */
function inList(values: string[]) {
  return sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );
}

export interface PreviewResult {
  filename: string;
  grain: 'campaign' | 'ad_group';
  recognised: Array<{ header: string; field: string }>;
  ignored: string[];
  missing: string[];
  currency: string | null;
  totalRows: number;
  accepted: number;
  rejected: Array<{ line: number; reason: string }>;
  rows: Array<{
    line: number;
    day: string;
    campaignId: string;
    campaignName: string;
    adGroupId: string | null;
    adGroupName: string | null;
    spend: number;
    metrics: Record<string, number>;
  }>;
}

/** Parsing happens without a database, so the preview cannot change anything. */
@Injectable()
export class ImportService {
  constructor(@Inject(DB) private readonly database: Database) {}

  private parse(filename: string, content: string): ImportPlan {
    // The grain is decided inside buildPlan, once for the whole file: an ad-group
    // column that holds a value on any row makes this an ad-group file, and then
    // every row must name its group or be refused with a reason.
    const plan = buildPlan(content);
    if (plan.layout.missing.length > 0) {
      throw new ValidationError(
        `The file is missing required columns: ${plan.layout.missing.join(', ')}`,
        { missing: plan.layout.missing, headers: plan.layout.recognised.map((item) => item.header) },
      );
    }
    if (plan.rows.length === 0 && plan.rejected.length === 0) {
      throw new ValidationError('The file has a header but no data rows');
    }
    if (plan.rows.length === 0) {
      throw new ValidationError('No row in the file could be imported', {
        rejected: plan.rejected.slice(0, 20),
        filename,
      });
    }
    return plan;
  }

  preview(filename: string, content: string): PreviewResult {
    const plan = this.parse(filename, content);
    return {
      filename,
      grain: plan.grain,
      recognised: plan.layout.recognised,
      ignored: plan.layout.ignored,
      missing: plan.layout.missing,
      currency: plan.currency,
      totalRows: plan.totalRows,
      accepted: plan.rows.length,
      rejected: plan.rejected.slice(0, 25).map((row) => ({ line: row.line, reason: row.reason })),
      rows: plan.rows.slice(0, 25).map((row) => ({
        line: row.line,
        day: row.day,
        campaignId: row.campaignId,
        campaignName: row.campaignName,
        adGroupId: row.adGroupId,
        adGroupName: row.adGroupName,
        spend: row.metrics.spend ?? 0,
        metrics: Object.fromEntries(
          Object.entries(row.metrics).map(([key, value]) => [key, value ?? 0]),
        ),
      })),
    };
  }

  async commit(
    adAccountId: string,
    filename: string,
    content: string,
    actor: string,
    requestId?: string,
  ): Promise<ApplyResult> {
    const plan = this.parse(filename, content);
    return applyPlan(this.database, { adAccountId, filename, plan, actor, requestId });
  }

  async history(adAccountId: string) {
    const batches = (await this.database.execute(sql`
      select id, filename, source, rows_total, rows_imported, rows_rejected,
             campaigns_touched, ad_groups_touched, grain, currency, status, created_by, created_at
      from import_batches
      where ad_account_id = ${adAccountId}
      order by created_at desc
      limit 25
    `)) as unknown as Row[];

    const ids = batches.map((batch) => String(batch.id));
    const errors = ids.length === 0
      ? []
      : ((await this.database.execute(sql`
          select batch_id, line_number, reason
          from import_row_errors
          where batch_id in (${inList(ids)})
          order by line_number
          limit 200
        `)) as unknown as Row[]);

    return batches.map((batch) => ({
      id: String(batch.id),
      filename: String(batch.filename),
      source: String(batch.source),
      rowsTotal: Number(batch.rows_total ?? 0),
      rowsImported: Number(batch.rows_imported ?? 0),
      rowsRejected: Number(batch.rows_rejected ?? 0),
      campaignsTouched: Number(batch.campaigns_touched ?? 0),
      adGroupsTouched: Number(batch.ad_groups_touched ?? 0),
      grain: String(batch.grain ?? 'campaign'),
      currency: batch.currency === null ? null : String(batch.currency),
      status: String(batch.status),
      createdBy: String(batch.created_by ?? ''),
      createdAt: batch.created_at instanceof Date ? batch.created_at.toISOString() : String(batch.created_at),
      rejected: errors
        .filter((error) => String(error.batch_id) === String(batch.id))
        .map((error) => ({ line: Number(error.line_number ?? 0), reason: String(error.reason) })),
    }));
  }
}

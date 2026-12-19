import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { DB } from '../common/tokens';

type Row = Record<string, unknown>;
function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

/**
 * The dashboard never calls a platform.
 *
 * Every number comes from our own tables: metric_snapshots, message_sends,
 * bookings and attribution, tracking_events. A platform that is down or
 * unconfigured changes the sentence on the tile, never the numbers, and "zero
 * because there is no key" is a different state from "zero because there was no
 * spend".
 */
@Injectable()
export class DashboardService {
  constructor(@Inject(DB) private readonly database: Database) {}

  async view(adAccountId: string, from: string, to: string) {
    const platforms = rows(
      await this.database.execute(sql`
        select platform, status, last_verified_at, last_error from platform_connections where ad_account_id = ${adAccountId}
      `),
    );
    const platformState = new Map(platforms.map((row) => [String(row.platform), row]));

    const metrics = rows(
      await this.database.execute(sql`
        select coalesce(dimensions->>'platform', 'unknown') as platform,
               sum(case when metric = 'spend' then value else 0 end)::numeric as spend,
               sum(case when metric = 'impressions' then value else 0 end)::numeric as impressions,
               sum(case when metric = 'clicks' then value else 0 end)::numeric as clicks,
               sum(case when metric = 'conversions' then value else 0 end)::numeric as conversions,
               count(*)::int as points
          from metric_snapshots
         where ad_account_id = ${adAccountId} and captured_at >= ${from}::timestamptz and captured_at < (${to}::timestamptz + interval '1 day')
         group by 1
      `),
    );

    const messages = rows(
      await this.database.execute(sql`
        select channel, status, coalesce(refusal_code, 'none') as code, count(*)::int as n
          from message_sends
         where ad_account_id = ${adAccountId} and queued_at >= ${from}::timestamptz and queued_at < (${to}::timestamptz + interval '1 day')
         group by 1, 2, 3
      `),
    );

    const revenue = rows(
      await this.database.execute(sql`
        select count(*)::int as bookings, coalesce(sum(total), 0)::numeric as revenue,
               count(*) filter (where attribution_id is not null)::int as attributed
          from bookings
         where ad_account_id = ${adAccountId} and archived_at is null
           and created_at >= ${from}::timestamptz and created_at < (${to}::timestamptz + interval '1 day')
      `),
    )[0];

    const tracking = rows(
      await this.database.execute(sql`
        select count(*)::int as received,
               count(*) filter (where matched_contact_key is not null)::int as matched,
               coalesce(max(forward_status), 'not_connected') as forward
          from tracking_events
         where ad_account_id = ${adAccountId} and occurred_at >= ${from}::timestamptz and occurred_at < (${to}::timestamptz + interval '1 day')
      `),
    )[0];

    const spend = metrics.reduce((sum, row) => sum + Number(row.spend ?? 0), 0);
    const clicks = metrics.reduce((sum, row) => sum + Number(row.clicks ?? 0), 0);
    const impressions = metrics.reduce((sum, row) => sum + Number(row.impressions ?? 0), 0);
    const conversions = metrics.reduce((sum, row) => sum + Number(row.conversions ?? 0), 0);
    const bookings = Number(revenue?.bookings ?? 0);
    const revenueTotal = Number(revenue?.revenue ?? 0);

    return {
      period: { from, to },
      platforms: ['tiktok', 'meta', 'google', 'snap', 'mock'].map((platform) => {
        const state = platformState.get(platform);
        const measured = metrics.find((row) => String(row.platform) === platform);
        return {
          platform,
          status: state ? String(state.status) : 'unconfigured',
          lastVerifiedAt: state?.last_verified_at ? new Date(String(state.last_verified_at)).toISOString() : null,
          hasMetrics: Boolean(measured),
          sentence: !state || String(state.status) !== 'connected'
            ? 'مفيش مفتاح مربوط. الأرقام المعروضة من عندنا بس.'
            : measured
              ? null
              : 'الحساب متصل، بس مفيش بيانات للفترة دي.',
        };
      }),
      performance: {
        spend,
        impressions,
        clicks,
        conversions,
        ctr: impressions > 0 ? clicks / impressions : null,
        cpc: clicks > 0 ? spend / clicks : null,
        cpl: conversions > 0 ? spend / conversions : null,
        cpb: bookings > 0 ? spend / bookings : null,
        byPlatform: metrics.map((row) => ({
          platform: String(row.platform),
          spend: Number(row.spend ?? 0),
          impressions: Number(row.impressions ?? 0),
          clicks: Number(row.clicks ?? 0),
          conversions: Number(row.conversions ?? 0),
        })),
        note: metrics.length === 0 ? 'لا نقاط قياس في هذه الفترة: لا يعني أن الإنفاق صفر، بل أن لا شيء وصلنا.' : null,
      },
      messages: {
        byChannel: messages.map((row) => ({
          channel: String(row.channel),
          status: String(row.status),
          code: String(row.code),
          count: Number(row.n),
        })),
        note: messages.length === 0 ? 'لا رسائل في هذه الفترة.' : null,
      },
      revenue: {
        bookings,
        revenue: revenueTotal,
        attributed: Number(revenue?.attributed ?? 0),
        unattributed: bookings - Number(revenue?.attributed ?? 0),
        costPerBooking: bookings > 0 && spend > 0 ? spend / bookings : null,
      },
      tracking: {
        received: Number(tracking?.received ?? 0),
        matched: Number(tracking?.matched ?? 0),
        forward: String(tracking?.forward ?? 'not_connected'),
        note: String(tracking?.forward ?? 'not_connected') === 'not_connected'
          ? 'التحويل إلى TikTok Events API غير مربوط: الأحداث محفوظة عندنا، ولا شيء يُرسل خارجًا.'
          : null,
      },
    };
  }
}

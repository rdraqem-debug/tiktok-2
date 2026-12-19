import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { newId, type Logger } from '@raqeem/shared';
import type { Database } from '@raqeem/db';
import { AuditService } from '../audit/audit.service';
import { JourneyTriggersService } from '../journeys/journey-triggers.service';
import { DB, LOGGER } from '../common/tokens';
import { hashIp, IP_SALT, normalisePhone } from './pii';
import { RateWindow, decideMatch, originAllowed, type MatchCandidate } from './rules';

type Row = Record<string, unknown>;

export interface TrackSite {
  id: string;
  adAccountId: string;
  name: string;
  publicKey: string;
  allowedOrigins: string[];
  createdAt: string;
}

export interface TrackEventInput {
  event: string;
  eventId?: string;
  occurredAt?: string;
  url?: string;
  referrer?: string;
  ctwaClid?: string;
  ttclid?: string;
  phone?: string;
  email?: string;
  campaignId?: string;
  adGroupId?: string;
  adId?: string;
  value?: number;
  currency?: string;
}

export interface TrackContext {
  origin: string | null;
  ip: string | null;
  userAgent: string | null;
  source: 'browser' | 'server';
}

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_PER_WINDOW = 120;

/**
 * First-party tracking.
 *
 * Events land in tracking_events with what the caller sent and what we could
 * resolve at that moment. Forwarding to TikTok is a queue whose rows read
 * `not_connected` until an account token exists: a state, not an error.
 *
 * The public endpoint is treated as hostile. The key only names an account, it
 * authorises nothing; origins are checked against the site's own list; bodies
 * are bounded by the schema; the rate limit is per key; and an unknown key is
 * answered exactly like a disabled one so the endpoint never confirms a key.
 */
@Injectable()
export class TrackingService {
  private readonly hits = new RateWindow(RATE_WINDOW_MS, RATE_MAX_PER_WINDOW);

  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JourneyTriggersService) private readonly triggers: JourneyTriggersService,
  ) {}

  async listSites(adAccountId: string): Promise<TrackSite[]> {
    const rows = (await this.database.execute(sql`
      select id, ad_account_id, name, public_key, allowed_origins, created_at
        from tracking_sites where ad_account_id = ${adAccountId} order by created_at desc
    `)) as unknown as Row[];
    return rows.map((row) => ({
      id: String(row.id),
      adAccountId: String(row.ad_account_id),
      name: String(row.name),
      publicKey: String(row.public_key),
      allowedOrigins: Array.isArray(row.allowed_origins) ? (row.allowed_origins as string[]) : [],
      createdAt: new Date(String(row.created_at)).toISOString(),
    }));
  }

  async createSite(
    adAccountId: string,
    input: { name: string; allowedOrigins: string[] },
    actor: string,
    requestId?: string,
  ): Promise<TrackSite> {
    const id = newId('trk');
    const publicKey = `tk_${randomBytes(16).toString('hex')}`;
    await this.database.execute(sql`
      insert into tracking_sites (id, ad_account_id, name, public_key, allowed_origins)
      values (${id}, ${adAccountId}, ${input.name}, ${publicKey}, ${JSON.stringify(input.allowedOrigins)}::jsonb)
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'tracking.site_created',
      entityType: 'tracking_site',
      entityId: id,
      adAccountId,
      after: { name: input.name, origins: input.allowedOrigins.length },
      requestId,
    });
    return {
      id,
      adAccountId,
      name: input.name,
      publicKey,
      allowedOrigins: input.allowedOrigins,
      createdAt: new Date().toISOString(),
    };
  }

  private async siteByKey(publicKey: string): Promise<{ id: string; adAccountId: string; allowedOrigins: string[] } | null> {
    const rows = (await this.database.execute(sql`
      select id, ad_account_id, allowed_origins from tracking_sites
       where public_key = ${publicKey} and disabled_at is null limit 1
    `)) as unknown as Row[];
    const row = rows[0];
    if (!row) return null;
    return {
      id: String(row.id),
      adAccountId: String(row.ad_account_id),
      allowedOrigins: Array.isArray(row.allowed_origins) ? (row.allowed_origins as string[]) : [],
    };
  }


  async record(
    publicKey: string,
    input: TrackEventInput,
    context: TrackContext,
  ): Promise<{ ok: boolean; status: number; id?: string; reason?: string }> {
    if (this.hits.hit(publicKey)) return { ok: false, status: 429, reason: 'too_many_events' };
    const site = await this.siteByKey(publicKey);
    if (!site) return { ok: false, status: 403, reason: 'rejected' };

    if (context.source === 'browser' && !originAllowed(site.allowedOrigins, context.origin)) {
      return { ok: false, status: 403, reason: 'origin_not_allowed' };
    }

    const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
    const eventAt = Number.isNaN(occurredAt.getTime()) ? new Date() : occurredAt;
    const match = await this.match(site.adAccountId, input);
    const id = newId('tev');

    await this.database.execute(sql`
      insert into tracking_events
        (id, ad_account_id, site_id, event_name, event_id, occurred_at, source, identifiers, url, referrer,
         user_agent, ip_hash, matched_contact_key, matched_customer_id, matched_campaign_id, matched_ad_group_id,
         matched_ad_id, match_note, forward_status)
      values (${id}, ${site.adAccountId}, ${site.id}, ${input.event}, ${input.eventId ?? null},
              ${eventAt.toISOString()}::timestamptz, ${context.source},
              ${JSON.stringify({
                ctwaClid: input.ctwaClid ?? null,
                ttclid: input.ttclid ?? null,
                phone: normalisePhone(input.phone),
                email: input.email ? input.email.trim().toLowerCase() : null,
                campaignId: input.campaignId ?? null,
                adGroupId: input.adGroupId ?? null,
                adId: input.adId ?? null,
                value: input.value ?? null,
                currency: input.currency ?? null,
              })}::jsonb,
              ${input.url ?? null}, ${input.referrer ?? null}, ${context.userAgent ?? null},
              ${hashIp(context.ip, IP_SALT)},
              ${match.contactKey}, ${match.customerId}, ${match.campaignId}, ${match.adGroupId}, ${match.adId},
              ${match.note}, 'not_connected')
      on conflict do nothing
    `);
    const triggerContact = match.contactKey ?? normalisePhone(input.phone);
    if (triggerContact) {
      await this.triggers.record({
        adAccountId: site.adAccountId,
        kind: 'tracking_event',
        contactKey: triggerContact,
        eventKey: input.event,
        payload: { eventId: id, campaignId: match.campaignId, adId: match.adId },
        occurredAt: eventAt,
      });
    }
    return { ok: true, status: 202, id };
  }

  /**
   * What we can say about this event from our own records, at receive time: a
   * click id first (it is the exact click), then the phone, then whatever
   * campaign or ad the caller named.
   */
  private async match(adAccountId: string, input: TrackEventInput): Promise<ReturnType<typeof decideMatch>> {
    const lookup = async (where: 'ctwa' | 'phone', value: string): Promise<MatchCandidate | null> => {
      const rows = (await this.database.execute(
        where === 'ctwa'
          ? sql`
              select contact_key, crm_customer_id, campaign_id, ad_group_id, ad_id
                from inbox_lead_attribution
               where ad_account_id = ${adAccountId} and ctwa_clid = ${value}
               order by captured_at desc limit 1
            `
          : sql`
              select contact_key, crm_customer_id, campaign_id, ad_group_id, ad_id
                from inbox_lead_attribution
               where ad_account_id = ${adAccountId} and contact_key = ${value}
               order by captured_at desc limit 1
            `,
      )) as unknown as Row[];
      const row = rows[0];
      if (!row) return null;
      return {
        contactKey: row.contact_key ? String(row.contact_key) : null,
        customerId: row.crm_customer_id ? String(row.crm_customer_id) : null,
        campaignId: row.campaign_id ? String(row.campaign_id) : null,
        adGroupId: row.ad_group_id ? String(row.ad_group_id) : null,
        adId: row.ad_id ? String(row.ad_id) : null,
      };
    };

    const byCtwa = input.ctwaClid ? await lookup('ctwa', input.ctwaClid) : null;
    const phone = normalisePhone(input.phone);
    const byPhone = !byCtwa && phone ? await lookup('phone', phone.replace(/^\+/, '')) : null;

    return decideMatch(
      {
        ctwaClid: input.ctwaClid,
        phone,
        ttclid: input.ttclid,
        campaignId: input.campaignId,
        adGroupId: input.adGroupId,
        adId: input.adId,
      },
      { byCtwa, byPhone },
    );
  }


  async listEvents(adAccountId: string, filters: { eventName?: string; matched?: 'yes' | 'no'; limit?: number }) {
    const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
    const name = filters.eventName ?? null;
    const matched = filters.matched ?? null;
    const rows = (await this.database.execute(sql`
      select id, event_name, event_id, occurred_at, received_at, source, url, referrer, ip_hash,
             matched_contact_key, matched_customer_id, matched_campaign_id, matched_ad_id, match_note,
             forward_status, forward_error, identifiers
        from tracking_events
       where ad_account_id = ${adAccountId}
         and (${name}::text is null or event_name = ${name}::text)
         and (${matched}::text is null
              or (${matched}::text = 'yes'
                  and match_note in ('matched_by_ctwa_clid', 'matched_by_phone'))
              or (${matched}::text = 'no'
                  and (match_note is null
                       or match_note not in ('matched_by_ctwa_clid', 'matched_by_phone'))))
       order by received_at desc
       limit ${limit}
    `)) as unknown as Row[];
    return rows.map((row) => ({
      id: String(row.id),
      eventName: String(row.event_name),
      eventId: row.event_id ? String(row.event_id) : null,
      occurredAt: new Date(String(row.occurred_at)).toISOString(),
      receivedAt: new Date(String(row.received_at)).toISOString(),
      source: String(row.source),
      url: row.url ? String(row.url) : null,
      referrer: row.referrer ? String(row.referrer) : null,
      matchedContactKey: row.matched_contact_key ? String(row.matched_contact_key) : null,
      matchedCustomerId: row.matched_customer_id ? String(row.matched_customer_id) : null,
      matchedCampaignId: row.matched_campaign_id ? String(row.matched_campaign_id) : null,
      matchedAdId: row.matched_ad_id ? String(row.matched_ad_id) : null,
      matchNote: row.match_note ? String(row.match_note) : null,
      forwardStatus: String(row.forward_status),
      forwardError: row.forward_error ? String(row.forward_error) : null,
      identifiers: (row.identifiers ?? {}) as Record<string, unknown>,
    }));
  }
}

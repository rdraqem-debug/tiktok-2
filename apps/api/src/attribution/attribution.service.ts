import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { AuditService } from '../audit/audit.service';
import { DB } from '../common/tokens';
import { resolveContactKey } from './contact-resolver';

type Row = Record<string, unknown>;

export interface ResolvedAttribution {
  attributionId: string;
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
  contactKey: string;
}

/**
 * The link between a booking and the ad that produced it.
 *
 * It is written at the moment the booking is made, not computed later, because
 * attribution changes and a booking must keep the campaign it was sold under.
 * The match is the contact key, resolved in one place (contact-resolver): the digits
 * of a phone reference, or an exact address match for an email reference, against
 * the handle the referral arrived on. Last touch wins, which is
 * the same rule the inbox shows; nothing is guessed, and an unresolvable booking
 * keeps null in every attribution column.
 */
@Injectable()
export class AttributionService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async resolveForContact(adAccountId: string, customerRef: string): Promise<ResolvedAttribution | null> {
    // One resolver for the whole codebase: a phone ref resolves by its digits, an
    // email ref resolves only if an address row knows it, and anything else
    // resolves to nobody. The digit strip that used to live here turned every
    // email ref into an empty string and attributed the booking to no one.
    const resolved = await resolveContactKey(this.database, adAccountId, customerRef);
    if (!resolved.contactKey) return null;
    const contactKey = resolved.contactKey;
    const rows = (await this.database.execute(sql`
      select id, campaign_id, ad_group_id, ad_id
        from inbox_lead_attribution
       where ad_account_id = ${adAccountId} and contact_key = ${contactKey}
       order by captured_at desc, id desc
       limit 1
    `)) as unknown as Row[];
    const row = rows[0];
    if (!row) return null;
    return {
      attributionId: String(row.id),
      campaignId: row.campaign_id ? String(row.campaign_id) : null,
      adGroupId: row.ad_group_id ? String(row.ad_group_id) : null,
      adId: row.ad_id ? String(row.ad_id) : null,
      contactKey,
    };
  }

  /**
   * Stamp a booking with the campaign that produced it. Called right after the
   * booking row exists, because the coupon engine owns that insert; the window
   * between the two is a booking with null attribution, which the reports show
   * as unknown rather than as zero.
   */
  async attachToBooking(
    adAccountId: string,
    bookingId: string,
    customerRef: string,
    actor: string,
    requestId?: string,
  ): Promise<ResolvedAttribution | null> {
    const resolved = await this.resolveForContact(adAccountId, customerRef);
    if (!resolved) {
      await this.audit.record({
        actorType: 'user',
        actorId: actor,
        action: 'booking.attribution_unresolved',
        entityType: 'booking',
        entityId: bookingId,
        adAccountId,
        after: { reason: 'no attribution for this contact' },
        requestId,
      });
      return null;
    }

    await this.database.execute(sql`
      update bookings
         set attribution_id = ${resolved.attributionId},
             campaign_id = ${resolved.campaignId},
             ad_group_id = ${resolved.adGroupId},
             ad_id = ${resolved.adId}
       where id = ${bookingId} and ad_account_id = ${adAccountId}
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'booking.attributed',
      entityType: 'booking',
      entityId: bookingId,
      adAccountId,
      after: {
        attributionId: resolved.attributionId,
        campaignId: resolved.campaignId,
        adGroupId: resolved.adGroupId,
        adId: resolved.adId,
      },
      requestId,
    });
    return resolved;
  }
}

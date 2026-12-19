import { randomUUID } from 'node:crypto';
import { sql, type Database } from '@raqeem/db';

/**
 * Attribution captured at lead intake.
 *
 * The real source of attribution is the referral object Meta attaches to the
 * first inbound WhatsApp message; this is the second door, for a lead that
 * arrives through the intake endpoint already carrying the ad it came from.
 * It writes an event, never an edit: a second lead from a different ad is a
 * second row, and the touch flags are recomputed the same way the inbox API
 * does it (see apps/api/src/inbox/inbox.service.ts refreshTouches).
 */
export interface IntakeAttributionInput {
  phone: string;
  adAccountId: string;
  campaignId?: string | null;
  adGroupId?: string | null;
  adId?: string | null;
  campaign?: string | null;
  raw?: Record<string, unknown> | null;
}

export function handleFromPhone(phone: string): string {
  return (phone || '').replace(/[^0-9]/g, '');
}

export async function recordIntakeAttribution(db: Database, input: IntakeAttributionInput): Promise<string | null> {
  const contactKey = handleFromPhone(input.phone);
  if (!contactKey) return null;
  const campaignId = input.campaignId ? String(input.campaignId) : null;
  const adGroupId = input.adGroupId ? String(input.adGroupId) : null;
  const adId = input.adId ? String(input.adId) : null;
  if (!campaignId && !adGroupId && !adId) return null;

  // Ids here only need to be unique and prefixed; the web app takes no
  // dependency on the shared id helper, which the API owns.
  const id = `iia_${randomUUID()}`;
  const raw = { ...(input.raw ?? {}), campaign: input.campaign ?? null, intake: 'crm/lead' };
  const inserted = (await db.execute(sql`
    insert into inbox_lead_attribution
      (id, ad_account_id, channel, contact_key, source, ad_id, ad_group_id, campaign_id, raw)
    values (${id}, ${input.adAccountId}, 'whatsapp', ${contactKey}, 'lead-intake',
            ${adId}, ${adGroupId}, ${campaignId}, ${JSON.stringify(raw)}::jsonb)
    on conflict do nothing
    returning id
  `)) as unknown as Array<{ id: string }>;
  if (inserted.length === 0) return null;

  await db.execute(sql`
    with ordered as (
      select id,
             row_number() over (order by captured_at asc, id asc) as first_rank,
             row_number() over (order by captured_at desc, id desc) as last_rank
        from inbox_lead_attribution
       where ad_account_id = ${input.adAccountId} and contact_key = ${contactKey}
    )
    update inbox_lead_attribution a
       set first_touch = (o.first_rank = 1),
           last_touch = (o.last_rank = 1)
      from ordered o
     where a.id = o.id
  `);
  return id;
}

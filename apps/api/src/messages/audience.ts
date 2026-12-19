import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { normaliseWaNumber } from '@raqeem/whatsapp';

type Row = Record<string, unknown>;

export interface AudienceFilter {
  kind: 'filter';
  /** 'any' leaves the rule out; the other values apply it. */
  optIn?: 'any' | 'opted_in' | 'opted_out';
  window?: 'any' | 'open' | 'closed';
  state?: 'any' | 'open' | 'pending' | 'closed';
  /** Only contacts attributed to this campaign. */
  campaignId?: string | null;
  /** Only contacts whose last inbound message is older than this many days. */
  inactiveDays?: number | null;
}

export interface CrmSelection {
  kind: 'crm_selection';
  contacts: Array<{ phone: string; name?: string | null }>;
}

/**
 * Addresses live in their own table because the system holds no email address
 * anywhere else. Until forms or an import fill it, this source returns nothing
 * and says so, which is the honest empty state, not a zero.
 */
export interface AddressAudience {
  kind: 'addresses';
  channel: 'email' | 'sms';
  /** Optional narrow list of contact keys (phones) to send to. */
  contactKeys?: string[];
}

/**
 * A materialised segment: the members as they were computed, not a query run at
 * send time. The pinned hash is the definition the campaign was approved
 * against, so an edited definition refuses with segment_stale instead of quietly
 * sending to a different list.
 */
export interface SegmentAudience {
  kind: 'segment';
  segmentId: string;
  definitionHash: string;
  /** The member set the campaign was approved against: count and stamp. */
  membershipHash?: string;
  memberCount?: number;
  channel?: 'email' | 'sms' | 'whatsapp';
}

export type Audience = AudienceFilter | CrmSelection | AddressAudience | SegmentAudience;

export interface Recipient {
  contactKey: string;
  waId: string;
  name: string | null;
  /** The address this channel reaches the contact at (email or sms only). */
  address?: string | null;
  /** The campaign the conversation is attributed to, when one is known. */
  campaign: string | null;
}

/**
 * Turning an audience into people.
 *
 * Two sources only: our own WhatsApp contacts with a filter over what we
 * actually know about them, and specific CRM customers the user searched for.
 * A saved `audiences` row is a definition with no members, so it cannot be a
 * source; the caller is told that instead of being shown a zero.
 */

/**
 * How a selected key is compared to a stored contact key.
 *
 * A phone key compares on its digits, so "+971 50 326 0610" finds 971503260610.
 * Anything else compares exactly, lowercased: an email key stripped to digits is
 * an empty string, and an empty string matched every other email-keyed row, which
 * sent a campaign to people nobody selected. An empty key is refused, not matched.
 */
function normaliseAudienceKey(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  const digits = raw.replace(/[^0-9]/g, '');
  const looksLikePhone = /^[+]?[0-9][0-9\s-]{6,}$/.test(raw) && digits.length >= 8 && digits.length <= 15;
  return looksLikePhone ? digits : raw.toLowerCase();
}

export async function resolveRecipients(
  database: Database,
  adAccountId: string,
  audience: Audience | null | undefined,
): Promise<{
  recipients: Recipient[];
  note: string | null;
  refusal?: string | null;
  skipped?: number;
  pin?: { definitionHash: string; membershipHash: string | null; memberCount: number } | null;
}> {
  if (!audience) return { recipients: [], note: 'لا جمهور محدد' };

  if (audience.kind === 'segment') {
    const segment = ((await database.execute(sql`
      select id, definition_hash, computed_hash, membership_hash, computed_at, member_count, last_error
        from segments where id = ${audience.segmentId} and ad_account_id = ${adAccountId} limit 1
    `)) as unknown as Row[])[0];
    if (!segment) return { recipients: [], note: 'الشريحة غير موجودة', refusal: 'segment_not_found' };
    if (segment.last_error) {
      return { recipients: [], note: `تعذّر حساب الشريحة: ${String(segment.last_error)}`, refusal: 'segment_stale' };
    }
    if (!segment.computed_at) return { recipients: [], note: 'الشريحة لم تُحسب بعد', refusal: 'segment_stale' };
    if (String(segment.definition_hash) !== String(audience.definitionHash)) {
      return {
        recipients: [],
        note: 'تعريف الشريحة تغيّر بعد اعتماد الحملة: احسبها من جديد واعتمد التعريف الجديد',
        refusal: 'segment_stale',
      };
    }
    if (!segment.computed_hash || String(segment.computed_hash) !== String(segment.definition_hash)) {
      return {
        recipients: [],
        note: 'أعضاء الشريحة محسوبون من تعريف أقدم: احسبها من جديد قبل الإرسال',
        refusal: 'segment_stale',
      };
    }
    // The definition can be identical while the people changed: a new contact
    // starts matching the same filter. Growth needs a fresh approval; a smaller
    // set may proceed, because consent and opt-out are re-checked per recipient
    // at send time and an ineligible recipient is skipped with a row.
    const pinnedCount = typeof audience.memberCount === 'number' ? audience.memberCount : null;
    const pinnedMembership = typeof audience.membershipHash === 'string' ? audience.membershipHash : null;
    const currentCount = Number(segment.member_count ?? 0);
    const currentMembership = segment.membership_hash ? String(segment.membership_hash) : null;
    if (pinnedMembership && currentMembership && pinnedMembership !== currentMembership) {
      if (pinnedCount === null || currentCount > pinnedCount) {
        return {
          recipients: [],
          note: `أعضاء الشريحة زادوا بعد الاعتماد: كان ${pinnedCount ?? '؟'} وصار ${currentCount}. اعرضها من جديد واعتمدها قبل الإرسال`,
          refusal: 'segment_membership_changed',
        };
      }
      if (currentCount === pinnedCount) {
        return {
          recipients: [],
          note: 'أعضاء الشريحة تغيّروا بعد الاعتماد بنفس العدد: اعتمد القائمة الجديدة قبل الإرسال',
          refusal: 'segment_membership_changed',
        };
      }
      // smaller set: allowed to proceed, and the difference is reported
    }
    const channel = audience.channel ?? 'whatsapp';
    const members = (await database.execute(sql`
      select m.contact_key, ca.address, l.contact_name
        from segment_members m
        left join contact_addresses ca
          on ca.ad_account_id = ${adAccountId} and ca.channel = ${channel} and ca.contact_key = m.contact_key
        left join (
          select wa_id, max(contact_name) as contact_name from whatsapp_messages group by wa_id
        ) l on l.wa_id = m.contact_key
       where m.segment_id = ${audience.segmentId}
       order by m.contact_key
       limit 5000
    `)) as unknown as Row[];
    if (members.length === 0) {
      return { recipients: [], note: 'الشريحة فارغة: لا أعضاء بعد الحساب', refusal: 'segment_empty' };
    }
    const reachable = channel === 'whatsapp' ? members : members.filter((row) => row.address);
    if (reachable.length === 0) {
      return {
        recipients: [],
        note: 'لا أحد من أعضاء الشريحة يملك عنواناً على هذه القناة',
        refusal: 'no_address',
      };
    }
    return {
      recipients: reachable.map((row) => ({
        contactKey: String(row.contact_key),
        waId: String(row.contact_key),
        name: row.contact_name ? String(row.contact_name) : null,
        address: row.address ? String(row.address) : null,
        campaign: null,
      })),
      note: null,
      refusal: null,
      pin: {
        definitionHash: String(segment.definition_hash),
        membershipHash: currentMembership,
        memberCount: currentCount,
      },
      // Consent is re-checked per recipient at send time, so this count can only
      // shrink between approval and send; it never grows.
      skipped: members.length - reachable.length,
    };
  }

  if (audience.kind === 'addresses') {
    const selected = Array.isArray(audience.contactKeys) ? audience.contactKeys.map((key) => String(key)) : [];
    if (selected.some((key) => normaliseAudienceKey(key) === null)) {
      return {
        recipients: [],
        note: 'في القائمة مفتاح فارغ: لا يمكن مطابقته بأحد، فلن يُرسل شيء',
        refusal: 'audience_key_empty',
      };
    }
    const keys = selected.length > 0 ? new Set(selected.map((key) => normaliseAudienceKey(key) as string)) : null;
    const all = (await database.execute(sql`
      select ca.contact_key, ca.address, l.contact_name
        from contact_addresses ca
        left join (
          select wa_id, max(contact_name) as contact_name from whatsapp_messages group by wa_id
        ) l on l.wa_id = ca.contact_key
       where ca.ad_account_id = ${adAccountId}
         and ca.channel = ${audience.channel}
       order by ca.contact_key
       limit 5000
    `)) as unknown as Row[];
    // The narrow list is applied here rather than in SQL: comparing in JS keeps the
    // query one shape, and the comparison rule lives in one function.
    const rows = keys
      ? all.filter((row) => {
          const key = normaliseAudienceKey(String(row.contact_key));
          return key !== null && keys.has(key);
        })
      : all;
    return {
      recipients: rows.map((row) => ({
        contactKey: String(row.contact_key),
        waId: String(row.contact_key),
        name: row.contact_name ? String(row.contact_name) : null,
        address: String(row.address),
        campaign: null,
      })),
      note: rows.length === 0 ? 'لا عناوين لهذه القناة بعد: لا شيء في contact_addresses' : null,
    };
  }

  if (audience.kind === 'crm_selection') {
    const seen = new Set<string>();
    const recipients: Recipient[] = [];
    for (const contact of audience.contacts ?? []) {
      const waId = normaliseWaNumber(contact.phone);
      if (waId.length < 8 || seen.has(waId)) continue;
      seen.add(waId);
      recipients.push({ contactKey: waId, waId, name: contact.name ?? null, campaign: null });
    }
    return {
      recipients,
      note: recipients.length === 0 ? 'لم يُختر أي عميل من الـCRM' : null,
    };
  }

  const optIn = audience.optIn ?? 'any';
  const window = audience.window ?? 'any';
  const state = audience.state ?? 'any';
  const campaignId = audience.campaignId ?? null;
  const inactiveDays = audience.inactiveDays ?? null;

  const rows = (await database.execute(sql`
    with last as (
      select wa_id,
             max(created_at) filter (where direction = 'inbound') as last_inbound,
             max(created_at) as last_message,
             max(contact_name) as contact_name
        from whatsapp_messages
       group by wa_id
    ),
    optin as (
      select distinct on (wa_id) wa_id, status
        from whatsapp_optins
       order by wa_id, recorded_at desc
    ),
    conv as (
      select distinct on (external_handle) external_handle, state
        from inbox_conversations
       where ad_account_id = ${adAccountId} and channel = 'whatsapp'
       order by external_handle, updated_at desc
    ),
    touch as (
      select distinct on (contact_key) contact_key, campaign_id
        from inbox_lead_attribution
       where ad_account_id = ${adAccountId} and last_touch = true
       order by contact_key, captured_at desc
    ),
    attributed as (
      select distinct contact_key from inbox_lead_attribution
       where ad_account_id = ${adAccountId} and last_touch = true
         and (${campaignId}::text is null or campaign_id = ${campaignId}::text)
    )
    select l.wa_id, l.contact_name, l.last_inbound, o.status as optin_status, c.state as conversation_state,
           cp.name as campaign_name
      from last l
      left join optin o on o.wa_id = l.wa_id
      left join conv c on c.external_handle = l.wa_id
      left join touch t on t.contact_key = l.wa_id
      left join campaigns cp on cp.id = t.campaign_id
     where (${campaignId}::text is null or exists (select 1 from attributed a where a.contact_key = l.wa_id))
       and (${optIn}::text = 'any'
            or (${optIn}::text = 'opted_in' and coalesce(o.status, 'none') = 'opted_in')
            or (${optIn}::text = 'opted_out' and o.status = 'opted_out'))
       and (${state}::text = 'any' or coalesce(c.state, 'open') = ${state}::text)
       and (${window}::text = 'any'
            or (${window}::text = 'open' and l.last_inbound is not null
                and l.last_inbound > now() - interval '24 hours')
            or (${window}::text = 'closed' and (l.last_inbound is null
                or l.last_inbound <= now() - interval '24 hours')))
       and (${inactiveDays}::int is null
            or l.last_message is null
            or l.last_message < now() - (${inactiveDays}::int || ' days')::interval)
     order by l.last_message desc nulls last
     limit 5000
  `)) as unknown as Row[];

  return {
    recipients: rows.map((row) => ({
      contactKey: String(row.wa_id),
      waId: String(row.wa_id),
      name: row.contact_name ? String(row.contact_name) : null,
      campaign: row.campaign_name ? String(row.campaign_name) : null,
    })),
    note: rows.length === 0 ? 'لا جهات اتصال تطابق هذا الفلتر' : null,
  };
}

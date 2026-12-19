import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';

type Row = Record<string, unknown>;

function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

/**
 * One place that turns a customer_ref into a contact.
 *
 * The live data made this necessary: bookings carry an email address in
 * customer_ref, while attribution used to strip everything but digits, which
 * turned an email into an empty string and attributed the booking to nobody.
 *
 * The rule, in order: the digits of the ref when they look like a phone, then an
 * exact match against contact_addresses, and null when neither matches. Null is
 * the honest answer; an empty string was the bug.
 */
export async function resolveContactKey(
  database: Database,
  adAccountId: string,
  customerRef: string | null | undefined,
): Promise<{ contactKey: string | null; matched: 'phone' | 'address' | null; address?: string }> {
  const raw = (customerRef ?? '').trim();
  if (!raw) return { contactKey: null, matched: null };

  const digits = raw.replace(/[^0-9]/g, '');
  const looksLikePhone = /^[+]?[0-9][0-9\s-]{6,}$/.test(raw) && digits.length >= 8 && digits.length <= 15;
  if (looksLikePhone) {
    const known = rows(
      await database.execute(sql`
        select contact_key from contact_addresses
         where ad_account_id = ${adAccountId}
           and regexp_replace(contact_key, '[^0-9]', '', 'g') = ${digits}
         limit 1
      `),
    )[0];
    if (known) return { contactKey: String(known.contact_key), matched: 'phone' };
    // A phone that no address row knows is still a contact key: the phone is
    // the key the inbox and the CRM already use.
    return { contactKey: digits, matched: 'phone' };
  }

  const address = rows(
    await database.execute(sql`
      select contact_key, address from contact_addresses
       where ad_account_id = ${adAccountId} and lower(address) = ${raw.toLowerCase()}
       limit 1
    `),
  )[0];
  if (address) {
    return { contactKey: String(address.contact_key), matched: 'address', address: String(address.address) };
  }
  return { contactKey: null, matched: null };
}

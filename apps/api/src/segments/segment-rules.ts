import { sql, type SQL } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { ValidationError } from '@raqeem/shared';
import { resolveContactKey } from '../attribution/contact-resolver';

export type SegmentRule = { field: string; op: string; value?: string | number | null };
export type SegmentMember = { contactKey: string; matched: Array<Record<string, unknown>>; score: number | null };

type Row = Record<string, unknown>;
function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

/**
 * The universe a segment can draw from: everyone the account knows about, keyed
 * the same way the inbox and the CRM key people. A booking ref that resolves to
 * an address adds that contact; a ref that resolves to nothing adds no one and
 * is not silently turned into an empty contact.
 */
const CANDIDATES = (adAccountId: string) => sql`
  booking_contacts as (
    select b.id, b.total, b.status, b.created_at, b.market,
           coalesce(
             ca.contact_key,
             case when b.customer_ref ~ '^[+]?[0-9][0-9[:space:]-]{6,}$'
                   and length(regexp_replace(b.customer_ref, '[^0-9]', '', 'g')) between 8 and 15
                  then regexp_replace(b.customer_ref, '[^0-9]', '', 'g')
             end
           ) as contact_key
      from bookings b
      left join contact_addresses ca
        on ca.ad_account_id = ${adAccountId} and ca.channel = 'email' and lower(ca.address) = lower(b.customer_ref)
     where b.ad_account_id = ${adAccountId} and b.archived_at is null
  ),
  candidates as (
    select distinct contact_key from contact_addresses where ad_account_id = ${adAccountId} and contact_key is not null
    union
    select distinct contact_key from lead_scores where ad_account_id = ${adAccountId}
    union
    select distinct contact_key from booking_contacts where contact_key is not null
  )
`;

type FieldKind = 'number' | 'text' | 'boolean';

interface Field {
  label: string;
  ops: string[];
  /** The type the comparison must cast to. A boolean compared as text is the bug that broke compute. */
  kind: FieldKind;
  /** Fixed choices, so the builder renders a select instead of free text. */
  options?: string[];
  sql: (a: string, v: unknown) => SQL;
  /** A field whose comparison is not "left op value", such as has-channel. */
  compare?: (a: string, op: string, v: unknown) => SQL;
}

const FIELDS: Record<string, Field> = {
  booking_total: {
    label: 'إجمالي الحجوزات المؤكدة (ر.س)',
    ops: ['gte', 'lte'],
    kind: 'number',
    sql: (a, v) => sql`coalesce((select sum(bc.total) from booking_contacts bc where bc.status = 'confirmed' and bc.contact_key = c.contact_key), 0)`,
  },
  booking_count: {
    label: 'عدد الحجوزات المؤكدة',
    ops: ['gte', 'lte'],
    kind: 'number',
    sql: (a) => sql`coalesce((select count(*) from booking_contacts bc where bc.status = 'confirmed' and bc.contact_key = c.contact_key), 0)`,
  },
  days_since_booking: {
    label: 'أيام منذ آخر حجز',
    ops: ['gte', 'lte'],
    kind: 'number',
    sql: (a) => sql`coalesce((select extract(day from now() - max(bc.created_at))::int from booking_contacts bc where bc.contact_key = c.contact_key), 9999)`,
  },
  market: {
    label: 'السوق',
    ops: ['eq', 'ne'],
    kind: 'text',
    sql: (a) => sql`coalesce((select max(bc.market) from booking_contacts bc where bc.contact_key = c.contact_key), '')`,
  },
  score: {
    label: 'درجة الاهتمام',
    ops: ['gte', 'lte'],
    kind: 'number',
    sql: (a) => sql`coalesce((select s.score from lead_scores s where s.ad_account_id = ${a} and s.contact_key = c.contact_key), 0)`,
  },
  band: {
    label: 'شريحة الدرجة',
    ops: ['eq', 'ne'],
    kind: 'text',
    options: ['hot', 'warm', 'cold'],
    sql: (a) => sql`coalesce((select s.band from lead_scores s where s.ad_account_id = ${a} and s.contact_key = c.contact_key), 'غير معروف')`,
  },
  email_consent: {
    label: 'موافقة البريد',
    ops: ['eq'],
    kind: 'text',
    options: ['opted_in', 'opted_out', 'غير معروف'],
    sql: (a) => sql`coalesce((select o.status from whatsapp_optins o join contact_addresses ca on ca.address = o.address and ca.ad_account_id = ${a} and ca.channel = 'email' where ca.contact_key = c.contact_key order by o.recorded_at desc limit 1), 'غير معروف')`,
  },
  has_channel: {
    label: 'يملك قناة',
    // eq = has an address on this channel, ne = has none. The value is the
    // channel, and the comparison is a boolean, cast as a boolean.
    ops: ['eq', 'ne'],
    kind: 'boolean',
    options: ['email', 'sms', 'whatsapp'],
    sql: (a, v) => sql`(exists (select 1 from contact_addresses ca where ca.ad_account_id = ${a} and ca.channel = ${String(v)} and ca.contact_key = c.contact_key))`,
    compare: (a, op, v) => {
      const exists = sql`exists (select 1 from contact_addresses ca where ca.ad_account_id = ${a} and ca.channel = ${String(v)} and ca.contact_key = c.contact_key)`;
      return op === 'ne' ? sql`not (${exists})` : sql`(${exists})`;
    },
  },
};

export function fieldList() {
  return Object.entries(FIELDS).map(([field, meta]) => ({ field, label: meta.label, ops: meta.ops, kind: meta.kind, options: meta.options ?? null }));
}

/**
 * Every comparison casts both sides to the field's own type. A boolean field
 * compared as text is what produced a raw SQL error at compute, so the cast is
 * chosen by kind here and nowhere else.
 */
function predicate(adAccountId: string, rule: SegmentRule): SQL {
  const meta = FIELDS[rule.field];
  if (!meta) throw new ValidationError(`حقل غير معروف: ${rule.field}`);
  if (!meta.ops.includes(rule.op)) throw new ValidationError(`مقارنة غير مدعومة: ${rule.op}`);
  if (meta.compare) return meta.compare(adAccountId, rule.op, rule.value);
  const left = meta.sql(adAccountId, rule.value);
  if (meta.kind === 'number') {
    const bound = Number(rule.value);
    if (!Number.isFinite(bound)) throw new ValidationError(`قيمة غير رقمية للحقل ${meta.label}`);
    switch (rule.op) {
      case 'gte':
        return sql`(${left})::numeric >= ${bound}::numeric`;
      case 'lte':
        return sql`(${left})::numeric <= ${bound}::numeric`;
      case 'eq':
        return sql`(${left})::numeric = ${bound}::numeric`;
      case 'ne':
        return sql`(${left})::numeric <> ${bound}::numeric`;
      default:
        throw new ValidationError(`مقارنة غير مدعومة: ${rule.op}`);
    }
  }
  const value = rule.value === null || rule.value === undefined ? '' : String(rule.value);
  switch (rule.op) {
    case 'eq':
      return sql`(${left})::text = ${value}::text`;
    case 'ne':
      return sql`(${left})::text <> ${value}::text`;
    default:
      throw new ValidationError(`مقارنة غير مدعومة: ${rule.op}`);
  }
}

/**
 * Runs the definition and returns who matched plus, for each of them, which rule
 * hit and the value it saw. The evidence is the point: an operator can look at a
 * member and see why they are in, and look at the count and see why it is not
 * bigger.
 */
export async function runSegmentQuery(
  database: Database,
  adAccountId: string,
  definition: { all: SegmentRule[] },
  limit = 5000,
): Promise<{ count: number; members: SegmentMember[] }> {
  const rules = definition?.all ?? [];
  if (rules.length === 0) throw new ValidationError('الشريحة تحتاج قاعدة واحدة على الأقل');

  const evidence = rules.map((rule, index) => {
    const meta = FIELDS[rule.field];
    if (!meta) throw new ValidationError(`حقل غير معروف: ${rule.field}`);
    return sql`jsonb_build_object('index', ${index}::int, 'field', ${rule.field}::text, 'label', ${meta.label}::text, 'op', ${rule.op}::text, 'value', ${rule.value === null || rule.value === undefined ? null : String(rule.value)}::text, 'actual', (${meta.sql(adAccountId, rule.value)})::text)`;
  });

  const where = rules.map((rule) => predicate(adAccountId, rule));

  const matched = rows(
    await database.execute(sql`
      with ${CANDIDATES(adAccountId)}
      select c.contact_key,
             jsonb_build_array(${sql.join(evidence, sql`, `)}) as matched
        from candidates c
       where ${sql.join(where, sql` and `)}
       order by c.contact_key
       limit ${limit}
    `),
  );

  const scores = rows(
    await database.execute(sql`
      select contact_key, score from lead_scores where ad_account_id = ${adAccountId}
    `),
  );
  const scoreBy = new Map(scores.map((row) => [String(row.contact_key), Number(row.score)]));

  return {
    count: matched.length,
    members: matched.map((row) => ({
      contactKey: String(row.contact_key),
      matched: (row.matched as Array<Record<string, unknown>>) ?? [],
      score: scoreBy.get(String(row.contact_key)) ?? null,
    })),
  };
}


/**
 * The full count, not the length of the page. A preview that says "3" because it
 * sampled three rows is a lie about the size of the audience.
 */
export async function countSegment(
  database: Database,
  adAccountId: string,
  definition: { all: SegmentRule[] },
): Promise<number> {
  const rules = definition?.all ?? [];
  if (rules.length === 0) throw new ValidationError('الشريحة تحتاج قاعدة واحدة على الأقل');
  const where = rules.map((rule) => predicate(adAccountId, rule));
  const counted = rows(
    await database.execute(sql`
      with ${CANDIDATES(adAccountId)}
      select count(*)::int as n from candidates c
       where ${sql.join(where, sql` and `)}
    `),
  )[0];
  return Number(counted?.n ?? 0);
}

export { resolveContactKey };

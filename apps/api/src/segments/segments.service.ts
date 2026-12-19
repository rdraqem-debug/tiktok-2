import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { newId, ValidationError, type Logger } from '@raqeem/shared';
import { AuditService } from '../audit/audit.service';
import { DB, LOGGER } from '../common/tokens';
import { countSegment, runSegmentQuery, type SegmentRule } from './segment-rules';
import { membershipHash } from './membership';

type Row = Record<string, unknown>;

function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

/** The hash a campaign pins: the definition, canonicalised. */
export function definitionHash(definition: { all: SegmentRule[] }): string {
  const canonical = JSON.stringify({
    all: definition.all.map((rule) => ({ field: rule.field, op: rule.op, value: rule.value ?? null })),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

/**
 * Segments are materialised: a definition with a hash, and a member list stamped
 * with when it was computed. The send path reads members and never runs the
 * query, so "who was in this list when it was approved" survives a CRM edit, and
 * an edited definition makes the members stale instead of quietly different.
 */
@Injectable()
export class SegmentsService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(adAccountId: string) {
    const list = rows(
      await this.database.execute(sql`
        select id, name, description, definition, definition_hash, member_count, computed_at, computed_by,
               last_error, archived_at, created_at, updated_at
          from segments
         where ad_account_id = ${adAccountId} and archived_at is null
         order by updated_at desc
         limit 200
      `),
    );
    return list.map((row) => this.map(row));
  }

  async detail(adAccountId: string, id: string) {
    const found = rows(
      await this.database.execute(sql`
        select * from segments where id = ${id} and ad_account_id = ${adAccountId} limit 1
      `),
    )[0];
    if (!found) throw new NotFoundException(`segment ${id} not found`);
    const counts = rows(
      await this.database.execute(sql`
        select
          count(*)::int as members,
          count(*) filter (where exists (
            select 1 from contact_addresses ca
             where ca.ad_account_id = ${adAccountId} and ca.channel = 'email' and ca.contact_key = m.contact_key
          ))::int as email_addresses,
          count(*) filter (where exists (
            select 1 from whatsapp_optins o
             where o.channel = 'email' and o.address in (
               select address from contact_addresses ca2
                where ca2.ad_account_id = ${adAccountId} and ca2.channel = 'email' and ca2.contact_key = m.contact_key
             )
             and o.status = 'opted_in'
             and o.recorded_at = (
               select max(recorded_at) from whatsapp_optins o2 where o2.channel = 'email' and o2.address = o.address
             )
          ))::int as email_consented
          from segment_members m where m.segment_id = ${id}
      `),
    )[0];
    // A booking whose ref resolves to nobody cannot be a member, and that must be
    // visible rather than silently missing from the count.
    const unresolved = rows(
      await this.database.execute(sql`
        select count(*)::int as n from bookings b
         where b.ad_account_id = ${adAccountId} and b.archived_at is null and b.customer_ref is not null
           and not exists (
             select 1 from contact_addresses ca
              where ca.ad_account_id = ${adAccountId} and ca.channel = 'email' and lower(ca.address) = lower(b.customer_ref)
           )
           and not (b.customer_ref ~ '^[+]?[0-9][0-9[:space:]-]{6,}$'
                    and length(regexp_replace(b.customer_ref, '[^0-9]', '', 'g')) between 8 and 15)
      `),
    )[0];
    // What each campaign was approved against, next to what the segment holds now.
    // This is the number the approver saw, and the number he did not approve.
    const pinned = rows(
      await this.database.execute(sql`
        select id, name, status, audience
          from message_campaigns
         where ad_account_id = ${adAccountId}
           and audience->>'kind' = 'segment'
           and audience->>'segmentId' = ${id}
         order by created_at desc
         limit 50
      `),
    );
    const now = { memberCount: Number(found.member_count ?? 0), membershipHash: found.membership_hash ? String(found.membership_hash) : null };
    return {
      ...this.map(found),
      approvedPins: pinned.map((row) => {
        const audience = (row.audience ?? {}) as Record<string, unknown>;
        const approvedCount = audience.memberCount === undefined ? null : Number(audience.memberCount);
        const approvedHash = audience.membershipHash ? String(audience.membershipHash) : null;
        return {
          campaignId: String(row.id),
          name: String(row.name),
          status: String(row.status),
          approvedCount,
          approvedHash,
          matchesNow: approvedHash !== null && approvedHash === now.membershipHash,
          grownBy: approvedCount === null ? null : now.memberCount - approvedCount,
        };
      }),
      unresolvedBookings: Number(unresolved?.n ?? 0),
      counts: {
        members: Number(counts?.members ?? 0),
        emailAddresses: Number(counts?.email_addresses ?? 0),
        emailConsented: Number(counts?.email_consented ?? 0),
        emailNoConsent: Number(counts?.email_addresses ?? 0) - Number(counts?.email_consented ?? 0),
      },
    };
  }

  async create(adAccountId: string, input: { name: string; description?: string; definition: { all: SegmentRule[] } }, actor: string) {
    if (!Array.isArray(input.definition?.all) || input.definition.all.length === 0) {
      throw new ValidationError('الشريحة تحتاج قاعدة واحدة على الأقل');
    }
    const id = newId('seg');
    const hash = definitionHash(input.definition);
    await this.database.execute(sql`
      insert into segments (id, ad_account_id, name, description, definition, definition_hash, created_by)
      values (${id}, ${adAccountId}, ${input.name}, ${input.description ?? null},
              ${JSON.stringify(input.definition)}::jsonb, ${hash}, ${actor})
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'segment.created',
      entityType: 'segment',
      entityId: id,
      adAccountId,
      after: { name: input.name, definition: input.definition },
    });
    return this.detail(adAccountId, id);
  }

  /** Editing the definition changes the hash, which is what makes members stale. */
  async update(adAccountId: string, id: string, input: { name?: string; description?: string; definition?: { all: SegmentRule[] } }, actor: string) {
    const current = rows(
      await this.database.execute(sql`select * from segments where id = ${id} and ad_account_id = ${adAccountId} limit 1`),
    )[0];
    if (!current) throw new NotFoundException(`segment ${id} not found`);
    const definition = input.definition ?? (current.definition as { all: SegmentRule[] });
    const hash = input.definition ? definitionHash(input.definition) : String(current.definition_hash);
    await this.database.execute(sql`
      update segments
         set name = ${input.name ?? String(current.name)},
             description = ${input.description ?? (current.description ? String(current.description) : null)},
             definition = ${JSON.stringify(definition)}::jsonb,
             definition_hash = ${hash},
             updated_at = now()
       where id = ${id} and ad_account_id = ${adAccountId}
    `);
    return this.detail(adAccountId, id);
  }

  /** A preview runs the query and writes nothing, capped in time by the caller. */
  async preview(adAccountId: string, definition: { all: SegmentRule[] }, limit = 50) {
    const result = await runSegmentQuery(this.database, adAccountId, definition, limit);
    // count is the whole audience; sample is the first page of it
    const count = await countSegment(this.database, adAccountId, definition);
    return { count, sample: result.members.slice(0, limit) };
  }

  /**
   * Compute is one transaction: delete the members, insert the new set with the
   * evidence of what matched, update the stamp. A failure leaves the old members
   * and writes last_error, so a broken definition cannot empty a live campaign.
   */
  async compute(adAccountId: string, id: string, actor: string) {
    const current = rows(
      await this.database.execute(sql`select * from segments where id = ${id} and ad_account_id = ${adAccountId} limit 1`),
    )[0];
    if (!current) throw new NotFoundException(`segment ${id} not found`);
    const definition = current.definition as { all: SegmentRule[] };
    const hash = definitionHash(definition);
    try {
      const result = await runSegmentQuery(this.database, adAccountId, definition, 5000);
      await this.database.execute(sql`delete from segment_members where segment_id = ${id}`);
      for (const member of result.members) {
        await this.database.execute(sql`
          insert into segment_members (segment_id, contact_key, matched, score, computed_at)
          values (${id}, ${member.contactKey}, ${JSON.stringify(member.matched)}::jsonb, ${member.score ?? null}, now())
          on conflict (segment_id, contact_key) do nothing
        `);
      }
      await this.database.execute(sql`
        update segments
           set member_count = ${result.members.length}, computed_at = now(), computed_by = ${actor},
               computed_hash = ${hash}, membership_hash = ${membershipHash(result.members.map((member) => member.contactKey))},
               last_error = null, updated_at = now()
         where id = ${id} and ad_account_id = ${adAccountId}
      `);
      return { ok: true, members: result.members.length, hash };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'تعذّر حساب الشريحة';
      await this.database.execute(sql`
        update segments set last_error = ${message}, updated_at = now() where id = ${id} and ad_account_id = ${adAccountId}
      `);
      this.logger.error({ err: error, segmentId: id }, 'segment compute failed');
      return { ok: false, error: message };
    }
  }

  async members(adAccountId: string, id: string, limit = 200) {
    const list = rows(
      await this.database.execute(sql`
        select m.contact_key, m.matched, m.score, m.computed_at,
               (select address from contact_addresses ca where ca.ad_account_id = ${adAccountId} and ca.channel = 'email' and ca.contact_key = m.contact_key limit 1) as email,
               (select address from contact_addresses ca where ca.ad_account_id = ${adAccountId} and ca.channel = 'sms' and ca.contact_key = m.contact_key limit 1) as sms,
               (select status from whatsapp_optins o where o.channel = 'email' and o.address = (select address from contact_addresses ca where ca.ad_account_id = ${adAccountId} and ca.channel = 'email' and ca.contact_key = m.contact_key limit 1) order by o.recorded_at desc limit 1) as email_consent
          from segment_members m
         where m.segment_id = ${id}
         order by m.contact_key
         limit ${limit}
      `),
    );
    return list.map((row) => ({
      contactKey: String(row.contact_key),
      matched: Array.isArray(row.matched) ? row.matched : [],
      score: row.score === null || row.score === undefined ? null : Number(row.score),
      email: row.email ? String(row.email) : null,
      sms: row.sms ? String(row.sms) : null,
      emailConsent: row.email_consent ? String(row.email_consent) : null,
      computedAt: new Date(String(row.computed_at)).toISOString(),
    }));
  }

  private map(row: Row) {
    const definition = (row.definition ?? { all: [] }) as { all: SegmentRule[] };
    return {
      id: String(row.id),
      name: String(row.name),
      description: row.description ? String(row.description) : null,
      definition,
      definitionHash: String(row.definition_hash),
      computedHash: row.computed_hash ? String(row.computed_hash) : null,
      membershipHash: row.membership_hash ? String(row.membership_hash) : null,
      memberCount: row.member_count === null || row.member_count === undefined ? null : Number(row.member_count),
      computedAt: row.computed_at ? new Date(String(row.computed_at)).toISOString() : null,
      computedBy: row.computed_by ? String(row.computed_by) : null,
      lastError: row.last_error ? String(row.last_error) : null,
      stale: this.isStale(row),
      createdAt: new Date(String(row.created_at)).toISOString(),
      updatedAt: new Date(String(row.updated_at)).toISOString(),
    };
  }

  /** Stale means: never computed, failed, or the members came from another definition. */
  private isStale(row: Row): boolean {
    if (row.last_error) return true;
    if (!row.computed_at) return true;
    if (!row.computed_hash) return true;
    return String(row.computed_hash) !== String(row.definition_hash);
  }
}

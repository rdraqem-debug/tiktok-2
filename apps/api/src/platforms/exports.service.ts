import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { newId, type Logger } from '@raqeem/shared';
import { AuditService } from '../audit/audit.service';
import { DB, LOGGER } from '../common/tokens';
import { adapterFor, type Platform } from './adapters';

type Row = Record<string, unknown>;
function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}
function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * Retargeting is a segment export, and consent is enforced on the way out.
 *
 * The segment may contain anyone. The export walks its members, keeps only those
 * with a live opt-in for the channel and an identifier, hashes what it keeps, and
 * records a row for every member kept and every member dropped with the reason.
 * No raw phone or email leaves toward a platform.
 */
@Injectable()
export class ExportsService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(adAccountId: string) {
    const list = rows(
      await this.database.execute(sql`
        select e.*, s.name as segment_name
          from audience_exports e left join segments s on s.id = e.segment_id
         where e.ad_account_id = ${adAccountId}
         order by e.created_at desc limit 200
      `),
    );
    return list.map((row) => this.map(row));
  }

  async detail(adAccountId: string, id: string) {
    const found = rows(
      await this.database.execute(sql`
        select e.*, s.name as segment_name from audience_exports e left join segments s on s.id = e.segment_id
         where e.id = ${id} and e.ad_account_id = ${adAccountId} limit 1
      `),
    )[0];
    if (!found) throw new NotFoundException(`export ${id} not found`);
    const members = rows(
      await this.database.execute(sql`
        select contact_key, hashed_identifier, included, reason
          from audience_export_members where export_id = ${id} order by included desc, contact_key limit 1000
      `),
    );
    // A sent export is a snapshot of the platform's audience. If any member it
    // carried has since opted out, the copy on the platform is stale and the
    // screen has to say so instead of looking current.
    let staleSinceSend = 0;
    if (String(found.status) === 'sent') {
      // Check the consent the export actually relied on: an email export is stale
      // when an email opt-in went away, a phone export when the WhatsApp one did.
      const identifierKind = String(found.identifier_kind ?? 'phone_sha256');
      const consentChannel = identifierKind === 'email_sha256' ? 'email' : 'whatsapp';
      const addressChannel = identifierKind === 'email_sha256' ? 'email' : 'sms';
      const included = members.filter((member) => Boolean(member.included));
      for (const member of included) {
        const consent = rows(
          await this.database.execute(sql`
            select o.status from whatsapp_optins o
             where o.channel = ${consentChannel}
               and o.address = (
                 select ca.address from contact_addresses ca
                  where ca.ad_account_id = ${adAccountId} and ca.channel = ${addressChannel}
                    and ca.contact_key = ${String(member.contact_key)} limit 1
               )
             order by o.recorded_at desc limit 1
          `),
        )[0];
        if (!consent || String(consent.status) !== 'opted_in') staleSinceSend += 1;
      }
    }
    return {
      ...this.map(found),
      staleSinceSend,
      staleSentence: staleSinceSend > 0
        ? `الجمهور المرفوع مش بيتحدث لوحده: ${staleSinceSend} من الأعضاء أوقفوا الموافقة بعد الرفع، فأعد التصدير.`
        : null,
      members: members.map((member) => ({
        contactKey: String(member.contact_key),
        hashedIdentifier: member.hashed_identifier ? String(member.hashed_identifier).slice(0, 16) : null,
        included: Boolean(member.included),
        reason: member.reason ? String(member.reason) : null,
      })),
    };
  }

  async create(adAccountId: string, input: { segmentId: string; platform: Platform; identifierKind?: string }, actor: string) {
    const segment = rows(
      await this.database.execute(sql`select id, name from segments where id = ${input.segmentId} and ad_account_id = ${adAccountId} limit 1`),
    )[0];
    if (!segment) throw new NotFoundException('segment not found');
    const id = newId('aex');
    await this.database.execute(sql`
      insert into audience_exports (id, ad_account_id, segment_id, platform, identifier_kind, status, created_by)
      values (${id}, ${adAccountId}, ${input.segmentId}, ${input.platform}, ${input.identifierKind ?? 'phone_sha256'}, 'draft', ${actor})
    `);
    return this.detail(adAccountId, id);
  }

  /** Walks the segment, decides per member, writes the rows and the counts. */
  async prepare(adAccountId: string, id: string, actor: string) {
    const found = rows(
      await this.database.execute(sql`select * from audience_exports where id = ${id} and ad_account_id = ${adAccountId} limit 1`),
    )[0];
    if (!found) throw new NotFoundException(`export ${id} not found`);
    const members = rows(
      await this.database.execute(sql`
        select m.contact_key,
               (select ca.address from contact_addresses ca
                 where ca.ad_account_id = ${adAccountId} and ca.channel = 'sms' and ca.contact_key = m.contact_key limit 1) as phone,
               (select ca.address from contact_addresses ca
                 where ca.ad_account_id = ${adAccountId} and ca.channel = 'email' and ca.contact_key = m.contact_key limit 1) as email
          from segment_members m where m.segment_id = ${String(found.segment_id)}
      `),
    );

    await this.database.execute(sql`delete from audience_export_members where export_id = ${id}`);
    let included = 0;
    let noConsent = 0;
    let noIdentifier = 0;
    const kept: string[] = [];
    for (const member of members) {
      const phone = member.phone ? String(member.phone) : null;
      const email = member.email ? String(member.email) : null;
      const identifier = found.identifier_kind === 'email_sha256' ? email : (phone ?? email);
      const consentChannel = found.identifier_kind === 'email_sha256' ? 'email' : 'whatsapp';
      const consent = identifier
        ? rows(
            await this.database.execute(sql`
              select status from whatsapp_optins
               where channel = ${consentChannel} and address = ${identifier}
               order by recorded_at desc limit 1
            `),
          )[0]
        : undefined;
      let reason: string;
      let hashed: string | null = null;
      if (!identifier) {
        reason = 'no_identifier';
        noIdentifier += 1;
      } else if (!consent || String(consent.status) !== 'opted_in') {
        reason = String(consent?.status) === 'opted_out' ? 'opted_out' : 'no_opt_in';
        noConsent += 1;
      } else {
        reason = 'included';
        hashed = sha256(identifier.trim().toLowerCase());
        included += 1;
        kept.push(hashed);
      }
      await this.database.execute(sql`
        insert into audience_export_members (export_id, contact_key, hashed_identifier, included, reason)
        values (${id}, ${String(member.contact_key)}, ${hashed}, ${reason === 'included'}, ${reason})
        on conflict (export_id, contact_key) do nothing
      `);
    }
    const payloadHash = sha256(kept.sort().join('\n'));
    await this.database.execute(sql`
      update audience_exports set
        status = ${included > 0 ? 'ready' : 'draft'},
        member_count = ${members.length},
        included_count = ${included},
        excluded_no_consent = ${noConsent},
        excluded_no_identifier = ${noIdentifier},
        payload_sha256 = ${payloadHash},
        refusal_code = ${included === 0 ? (noConsent > 0 ? 'audience_no_consent' : 'audience_no_identifier') : null},
        refusal_reason = ${included === 0 ? 'مفيش أعضاء بموافقة سارية أو بمعرّف صالح، فمفيش جمهور يترفع.' : null}
       where id = ${id} and ad_account_id = ${adAccountId}
    `);
    await this.audit.record({
      actorType: 'user', actorId: actor, action: 'audience.export_prepared', entityType: 'audience_export',
      entityId: id, adAccountId, after: { members: members.length, included, noConsent, noIdentifier },
    });
    return this.detail(adAccountId, id);
  }

  /** Push only through a connected platform; otherwise the reason, in words. */
  async push(adAccountId: string, id: string, actor: string) {
    const found = rows(
      await this.database.execute(sql`select * from audience_exports where id = ${id} and ad_account_id = ${adAccountId} limit 1`),
    )[0];
    if (!found) throw new NotFoundException(`export ${id} not found`);
    if (String(found.status) === 'draft') {
      return { ok: false, code: 'audience_not_ready', message: 'التصدير لسه مسودة: جهّز الأعضاء الأول.' };
    }
    const connection = rows(
      await this.database.execute(sql`
        select id, status from platform_connections
         where ad_account_id = ${adAccountId} and platform = ${String(found.platform)} limit 1
      `),
    )[0];
    if (!connection || String(connection.status) !== 'connected') {
      // Name the row's own state: the same sentence for a sent export would
      // contradict the «مرفوع» badge right above it.
      const state = String(found.status);
      const where = state === 'ready' ? '«جاهز»' : state === 'sent' ? '«مرفوع»' : '«حالته الحالية»';
      const reason = `المنصة مش مربوطة، فالتصدير متوقف عند ${where} ومش هيتبعت.`;
      await this.database.execute(sql`
        update audience_exports set refusal_code = 'audience_platform_unconfigured',
               refusal_reason = ${reason}
         where id = ${id}
      `);
      return {
        ok: false,
        code: 'audience_platform_unconfigured',
        message: `«${String(found.platform)}» مش مربوط، فالتصدير متوقف عند ${where} ومش هيتبعت.`,
      };
    }
    const adapter = adapterFor(String(found.platform) as Platform, this.logger);
    const result = await adapter.pushAudience(id);
    if (!result.ok) {
      await this.database.execute(sql`
        update audience_exports set status = 'failed', refusal_code = ${result.code ?? 'audience_push_failed'},
               refusal_reason = ${result.messageAr ?? null} where id = ${id}
      `);
      return { ok: false, code: result.code ?? 'audience_push_failed', message: result.messageAr ?? null };
    }
    await this.database.execute(sql`
      update audience_exports set status = 'sent', platform_audience_id = ${result.audienceId ?? null},
             sent_at = now(), connection_id = ${String(connection.id)}, refusal_code = null, refusal_reason = null
       where id = ${id}
    `);
    await this.audit.record({
      actorType: 'user', actorId: actor, action: 'audience.export_sent', entityType: 'audience_export',
      entityId: id, adAccountId, after: { platform: String(found.platform), audienceId: result.audienceId ?? null },
    });
    return this.detail(adAccountId, id);
  }

  private map(row: Row) {
    return {
      id: String(row.id),
      segmentId: String(row.segment_id),
      segmentName: row.segment_name ? String(row.segment_name) : null,
      platform: String(row.platform),
      status: String(row.status),
      memberCount: Number(row.member_count ?? 0),
      includedCount: Number(row.included_count ?? 0),
      excludedNoConsent: Number(row.excluded_no_consent ?? 0),
      excludedNoIdentifier: Number(row.excluded_no_identifier ?? 0),
      identifierKind: String(row.identifier_kind),
      payloadSha256: row.payload_sha256 ? String(row.payload_sha256) : null,
      platformAudienceId: row.platform_audience_id ? String(row.platform_audience_id) : null,
      refusalCode: row.refusal_code ? String(row.refusal_code) : null,
      refusalReason: row.refusal_reason ? String(row.refusal_reason) : null,
      createdAt: new Date(String(row.created_at)).toISOString(),
      sentAt: row.sent_at ? new Date(String(row.sent_at)).toISOString() : null,
    };
  }
}

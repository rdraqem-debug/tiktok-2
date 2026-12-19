import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { newId, ValidationError } from '@raqeem/shared';
import { DB } from '../common/tokens';

type Row = Record<string, unknown>;

export interface ImportLine {
  address: string;
  phone: string | null;
  name: string | null;
}

export interface ImportPreview {
  channel: 'email' | 'sms';
  batchId: string;
  wouldCreate: number;
  duplicates: Array<{ address: string; reason: string }>;
  optedOut: Array<{ address: string; reason: string }>;
  invalid: Array<{ line: string; reason: string }>;
  lines: ImportLine[];
  /** What the operator has to attest before anything is written. */
  attestation: string;
}

export const IMPORT_ATTESTATION =
  'أتعهد أن هؤلاء الأشخاص وافقوا على استلام الرسائل التسويقية، وأنني المسؤول عن هذا الإقرار.';

function parse(text: string, channel: 'email' | 'sms'): { lines: ImportLine[]; invalid: Array<{ line: string; reason: string }> } {
  const lines: ImportLine[] = [];
  const invalid: Array<{ line: string; reason: string }> = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^(address|email|phone|البريد|الجوال)/i.test(line) && line.includes(',')) continue; // header row
    const parts = line.split(/[,;\t]/).map((part) => part.trim());
    const address = parts[0] ?? '';
    const phone = parts[1] && /^\+?[0-9]{8,15}$/.test(parts[1].replace(/[\s-]/g, '')) ? parts[1].replace(/[\s-]/g, '') : null;
    const name = parts[2] ?? (parts[1] && !phone ? parts[1] : null);
    const valid =
      channel === 'email'
        ? /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)
        : /^\+?[0-9]{8,15}$/.test(address.replace(/[\s-]/g, ''));
    if (!valid) {
      invalid.push({ line, reason: channel === 'email' ? 'عنوان بريد غير صالح' : 'رقم غير صالح بصيغة E.164' });
      continue;
    }
    const key = address.toLowerCase();
    if (seen.has(key)) {
      invalid.push({ line, reason: 'مكرر داخل الملف نفسه' });
      continue;
    }
    seen.add(key);
    lines.push({ address, phone, name });
  }
  return { lines, invalid };
}

/**
 * Bringing addresses in by hand.
 *
 * An import is a consent source, but only if it is recorded: every address this
 * writes also writes its consent row with source import and the batch id as the
 * reference. Nothing is created without that row, so an imported address can
 * never be an assumed permission. A pasted list and a CSV are the same thing
 * here, one address per line, optional phone, optional name.
 */
@Injectable()
export class AddressImportService {
  constructor(@Inject(DB) private readonly database: Database) {}

  async batches(adAccountId: string, channel: 'email' | 'sms') {
    const list = (await this.database.execute(sql`
      select id, channel, attested_by, attested_at, would_create, created_count, duplicate_count, invalid_count, skipped_opt_out
        from message_import_batches
       where ad_account_id = ${adAccountId} and channel = ${channel}
       order by attested_at desc limit 50
    `)) as unknown as Row[];
    return list.map((row) => ({
      id: String(row.id),
      channel: String(row.channel),
      attestedBy: String(row.attested_by),
      attestedAt: new Date(String(row.attested_at)).toISOString(),
      wouldCreate: Number(row.would_create ?? 0),
      created: Number(row.created_count ?? 0),
      duplicates: Number(row.duplicate_count ?? 0),
      invalid: Number(row.invalid_count ?? 0),
      skippedOptOut: Number(row.skipped_opt_out ?? 0),
    }));
  }

  async preview(adAccountId: string, channel: 'email' | 'sms', text: string): Promise<ImportPreview> {
    if (!text.trim()) throw new ValidationError('الصق قائمة العناوين أولاً');
    const parsed = parse(text, channel);
    const batchId = newId('imp');
    const duplicates: Array<{ address: string; reason: string }> = [];
    const optedOut: Array<{ address: string; reason: string }> = [];
    const fresh: ImportLine[] = [];
    for (const line of parsed.lines) {
      const existing = (await this.database.execute(sql`
        select id from contact_addresses
         where ad_account_id = ${adAccountId} and channel = ${channel} and lower(address) = ${line.address.toLowerCase()}
         limit 1
      `)) as unknown as Row[];
      if (existing.length > 0) {
        duplicates.push({ address: line.address, reason: 'موجود بالفعل في القائمة' });
        continue;
      }
      // An existing opt-out wins over any import: the import never flips a
      // person back to opted_in.
      const consent = (await this.database.execute(sql`
        select status from whatsapp_optins
         where channel = ${channel} and lower(address) = ${line.address.toLowerCase()}
         order by recorded_at desc limit 1
      `)) as unknown as Row[];
      if (consent[0] && String(consent[0].status) === 'opted_out') {
        optedOut.push({ address: line.address, reason: 'طلب إيقاف مسجَّل: لا يُعاد إلى الموافقة بالاستيراد' });
        continue;
      }
      fresh.push(line);
    }
    return {
      channel,
      batchId,
      wouldCreate: fresh.length,
      duplicates,
      optedOut,
      invalid: parsed.invalid,
      lines: fresh,
      attestation: IMPORT_ATTESTATION,
    };
  }

  async commit(adAccountId: string, channel: 'email' | 'sms', text: string, actor: string, attested: boolean) {
    if (!attested) throw new ValidationError('الاستيراد يحتاج إقرارًا صريحًا قبل الإضافة');
    const preview = await this.preview(adAccountId, channel, text);
    // The batch is written first: the consent rows below point at it, so the
    // record says who attested and when, not that the person opted in.
    await this.database.execute(sql`
      insert into message_import_batches
        (id, ad_account_id, channel, attestation_text, attested_by, would_create, duplicate_count, invalid_count, skipped_opt_out)
      values (${preview.batchId}, ${adAccountId}, ${channel}, ${preview.attestation}, ${actor},
              ${preview.wouldCreate}, ${preview.duplicates.length}, ${preview.invalid.length}, ${preview.optedOut.length})
    `);
    let created = 0;
    for (const line of preview.lines) {
      const contactKey = line.phone ? line.phone.replace(/[^0-9]/g, '') : line.address;
      const addressId = newId('cad');
      await this.database.execute(sql`
        insert into contact_addresses (id, ad_account_id, contact_key, channel, address, source, source_ref,
                                       verified_at, verified_source, verified_by)
        values (${addressId}, ${adAccountId}, ${contactKey}, ${channel}, ${line.address}, 'import', ${preview.batchId},
                now(), 'operator_attestation', ${actor})
        on conflict (ad_account_id, channel, address) do nothing
      `);
      // The consent is written here, with the batch as its evidence. No row,
      // no address: an import is a source, an assumption is not.
      // source stays import, and the evidence names the batch whose operator
      // attested; nothing here claims the person opted in themselves.
      await this.database.execute(sql`
        insert into whatsapp_optins (id, wa_id, status, source, evidence, recorded_by, channel, address)
        values (${newId('woe')}, ${contactKey}, 'opted_in', 'import', ${'batch ' + preview.batchId + ' — إقرار المشغّل'}, ${actor}, ${channel}, ${line.address})
      `);
      created += 1;
    }
    await this.database.execute(sql`
      update message_import_batches set created_count = ${created} where id = ${preview.batchId}
    `);
    return {
      batchId: preview.batchId,
      created,
      duplicates: preview.duplicates.length,
      invalid: preview.invalid.length,
      optedOut: preview.optedOut.length,
    };
  }
}

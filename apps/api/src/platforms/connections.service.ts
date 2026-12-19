import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { newId, type Logger } from '@raqeem/shared';
import { AuditService } from '../audit/audit.service';
import { DB, LOGGER } from '../common/tokens';
import { TokenVaultService } from '../vault/token-vault.service';
import { adapterFor, type Platform, type VerifyResult } from './adapters';

type Row = Record<string, unknown>;
function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

export const PLATFORMS: Platform[] = ['tiktok', 'meta', 'google', 'snap', 'mock'];

/**
 * One connection layer, adapters behind it.
 *
 * A connection is `connected` only after a real read call succeeded against the
 * platform, and the check that proved it is stored. Saving a form never sets it.
 * The token goes to the vault; only its path and a ciphertext hash live here.
 */
@Injectable()
export class ConnectionsService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(TokenVaultService) private readonly vault: TokenVaultService,
  ) {}

  /** Every platform is listed, configured or not: a hidden platform looks like a bug. */
  async list(adAccountId: string) {
    const stored = rows(
      await this.database.execute(sql`select * from platform_connections where ad_account_id = ${adAccountId}`),
    );
    const byPlatform = new Map(stored.map((row) => [String(row.platform), row]));
    return PLATFORMS.map((platform) => {
      const row = byPlatform.get(platform);
      if (!row) {
        return {
          platform,
          status: 'unconfigured',
          externalAccountId: null,
          displayName: null,
          capabilityRead: false,
          capabilityWrite: false,
          lastVerifiedAt: null,
          lastError: null,
          message: this.stateMessage(platform, 'unconfigured', null),
        };
      }
      return {
        platform,
        status: String(row.status),
        externalAccountId: row.external_account_id ? String(row.external_account_id) : null,
        displayName: row.display_name ? String(row.display_name) : null,
        capabilityRead: Boolean(row.capability_read),
        capabilityWrite: Boolean(row.capability_write),
        lastVerifiedAt: row.last_verified_at ? new Date(String(row.last_verified_at)).toISOString() : null,
        lastError: row.last_error ? String(row.last_error) : null,
        message: this.stateMessage(platform, String(row.status), row.last_error ? String(row.last_error) : null),
      };
    });
  }

  async detail(adAccountId: string, platform: Platform) {
    const row = rows(
      await this.database.execute(sql`
        select * from platform_connections where ad_account_id = ${adAccountId} and platform = ${platform} limit 1
      `),
    )[0];
    const checks = row
      ? rows(
          await this.database.execute(sql`
            select checked_at, ok, probe, http_status, code, message_ar, details
              from connection_checks where connection_id = ${String(row.id)}
             order by checked_at desc limit 10
          `),
        )
      : [];
    return {
      platform,
      status: row ? String(row.status) : 'unconfigured',
      externalAccountId: row?.external_account_id ? String(row.external_account_id) : null,
      capabilityRead: row ? Boolean(row.capability_read) : false,
      capabilityWrite: row ? Boolean(row.capability_write) : false,
      scopes: row?.scopes ?? [],
      vaultPath: row?.vault_path ? String(row.vault_path) : null,
      keyVersion: row?.key_version ? String(row.key_version) : null,
      ciphertextHash: row?.ciphertext_hash ? String(row.ciphertext_hash) : null,
      tokenExpiresAt: row?.token_expires_at ? new Date(String(row.token_expires_at)).toISOString() : null,
      lastVerifiedAt: row?.last_verified_at ? new Date(String(row.last_verified_at)).toISOString() : null,
      lastError: row?.last_error ? String(row.last_error) : null,
      checks: checks.map((check) => ({
        at: new Date(String(check.checked_at)).toISOString(),
        ok: Boolean(check.ok),
        probe: String(check.probe),
        httpStatus: check.http_status === null || check.http_status === undefined ? null : Number(check.http_status),
        code: check.code ? String(check.code) : null,
        message: check.message_ar ? String(check.message_ar) : null,
      })),
    };
  }

  /** Saving a token makes the connection `pending`: nothing is claimed until a probe runs. */
  async save(adAccountId: string, platform: Platform, input: { token?: string; externalAccountId?: string | null }, actor: string) {
    const existing = rows(
      await this.database.execute(sql`
        select id from platform_connections where ad_account_id = ${adAccountId} and platform = ${platform} limit 1
      `),
    )[0];
    let vaultPath: string | null = null;
    let ciphertextHash: string | null = null;
    if (input.token && input.token.trim()) {
      try {
        const encrypted = await this.vault.encrypt(input.token.trim());
        vaultPath = `platform/${adAccountId}/${platform}`;
        // the vault returns the ciphertext and its key version; the hash is ours
        ciphertextHash = createHash('sha256').update(encrypted.ciphertext).digest('hex');
      } catch (error) {
        // A vault that cannot encrypt is a refusal with a reason, never a 500 and
        // never a token written to the database instead.
        this.logger.error({ err: error, platform }, 'vault encrypt failed');
        return {
          ok: false,
          code: 'vault_unavailable',
          message: 'الخزنة مش متاحة الآن، فالتوكن ما اتحفظش. صلّح الخزنة وأعد المحاولة — التوكن مش هيتكتب في قاعدة البيانات.',
        };
      }
    }
    if (existing) {
      await this.database.execute(sql`
        update platform_connections set
          status = 'pending',
          external_account_id = ${input.externalAccountId ?? null},
          vault_path = coalesce(${vaultPath}, vault_path),
          ciphertext_hash = coalesce(${ciphertextHash}, ciphertext_hash),
          last_error = null,
          updated_at = now()
         where id = ${String(existing.id)}
      `);
    } else {
      await this.database.execute(sql`
        insert into platform_connections (id, ad_account_id, platform, external_account_id, status, vault_path, ciphertext_hash, created_by)
        values (${newId('pcn')}, ${adAccountId}, ${platform}, ${input.externalAccountId ?? null}, 'pending', ${vaultPath}, ${ciphertextHash}, ${actor})
      `);
    }
    await this.audit.record({
      actorType: 'user', actorId: actor, action: 'connection.saved', entityType: 'platform_connection',
      entityId: `${adAccountId}:${platform}`, adAccountId, after: { platform, hasToken: Boolean(vaultPath) },
    });
    return this.detail(adAccountId, platform);
  }

  /** The probe. The state changes only because a real call succeeded or failed. */
  async verify(adAccountId: string, platform: Platform, actor: string) {
    const row = rows(
      await this.database.execute(sql`
        select * from platform_connections where ad_account_id = ${adAccountId} and platform = ${platform} limit 1
      `),
    )[0];
    const connectionId = row ? String(row.id) : null;
    if (!connectionId) {
      return { ok: false, code: 'platform_unconfigured', message: this.stateMessage(platform, 'unconfigured', null) };
    }
    const adapter = adapterFor(platform, this.logger);
    let result: VerifyResult;
    try {
      result = await adapter.verify();
    } catch (error) {
      result = {
        ok: false,
        probe: 'exception',
        code: 'platform_unreachable',
        messageAr: error instanceof Error ? error.message : 'تعذّر الوصول للمنصة',
      };
    }
    const status = result.ok ? 'connected' : this.failureStatus(result.code ?? null);
    await this.database.execute(sql`
      update platform_connections set
        status = ${status},
        capability_read = ${Boolean(result.capabilityRead)},
        capability_write = ${Boolean(result.capabilityWrite)},
        external_account_id = coalesce(${result.externalAccountId ?? null}, external_account_id),
        last_verified_at = now(),
        last_error = ${result.ok ? null : (result.messageAr ?? result.code ?? 'فشل التحقق')},
        updated_at = now()
       where id = ${connectionId}
    `);
    await this.database.execute(sql`
      insert into connection_checks (id, connection_id, ok, probe, http_status, code, message_ar, details)
      values (${newId('chk')}, ${connectionId}, ${result.ok}, ${result.probe}, ${result.httpStatus ?? null},
              ${result.code ?? null}, ${result.messageAr ?? null}, ${JSON.stringify(result.details ?? {})}::jsonb)
    `);
    await this.audit.record({
      actorType: 'user', actorId: actor, action: 'connection.verified', entityType: 'platform_connection',
      entityId: connectionId, adAccountId, after: { platform, ok: result.ok, status },
    });
    return { ok: result.ok, status, code: result.code ?? null, message: result.messageAr ?? null };
  }


  /**
   * Pull metrics through the adapter and write them into metric_snapshots.
   *
   * The dashboard reads those rows and never calls a platform on load; this is the
   * only path that puts a platform number into our tables, and it refuses in words
   * when the connection is not connected.
   */
  async sync(adAccountId: string, platform: Platform, from: string, to: string, actor: string) {
    const connection = rows(
      await this.database.execute(sql`
        select id, status from platform_connections where ad_account_id = ${adAccountId} and platform = ${platform} limit 1
      `),
    )[0];
    if (!connection) {
      return { ok: false, code: 'platform_unconfigured', message: this.stateMessage(platform, 'unconfigured', null) };
    }
    if (String(connection.status) !== 'connected') {
      return {
        ok: false,
        code: String(connection.status) === 'revoked' ? 'platform_token_expired' : 'platform_unconfigured',
        message: this.stateMessage(platform, String(connection.status), null),
      };
    }
    const adapter = adapterFor(platform, this.logger);
    const pulled = await adapter.pullMetrics(from, to);
    if (!pulled.ok) {
      return { ok: false, code: pulled.code ?? 'platform_unreachable', message: pulled.messageAr ?? null };
    }
    let written = 0;
    for (const row of pulled.rows) {
      for (const metric of ['spend', 'impressions', 'clicks', 'conversions'] as const) {
        const value = Number(row[metric] ?? 0);
        await this.database.execute(sql`
          insert into metric_snapshots (captured_at, ad_account_id, entity_type, entity_id, metric, value, dimensions)
          values (${row.date}::timestamptz, ${adAccountId}, 'account', ${platform}, ${metric}, ${value},
                  ${JSON.stringify({ platform, source: 'adapter_sync' })}::jsonb)
        `);
        written += 1;
      }
    }
    await this.audit.record({
      actorType: 'user', actorId: actor, action: 'connection.synced', entityType: 'platform_connection',
      entityId: String(connection.id), adAccountId, after: { platform, from, to, written },
    });
    return { ok: true, days: pulled.rows.length, written };
  }

  /**
   * Disconnect removes the connection row. The exports that pointed at it keep
   * their history: their connection reference goes null, so they still list and
   * say they need a connection again. 0025 makes the FK on delete set null; the
   * exports are released here too, so the row can go even on a database that has
   * not run that migration yet.
   */
  async disconnect(adAccountId: string, platform: Platform, actor: string) {
    const row = rows(
      await this.database.execute(sql`
        select id from platform_connections where ad_account_id = ${adAccountId} and platform = ${platform} limit 1
      `),
    )[0];
    if (!row) throw new NotFoundException(`connection ${platform} not found`);
    const released = rows(
      await this.database.execute(sql`
        update audience_exports set connection_id = null where connection_id = ${String(row.id)} returning id
      `),
    );
    await this.database.execute(sql`delete from platform_connections where id = ${String(row.id)}`);
    await this.audit.record({
      actorType: "user", actorId: actor, action: "connection.disconnected", entityType: "platform_connection",
      entityId: String(row.id), adAccountId, after: { platform, releasedExports: released.length },
    });
    return this.detail(adAccountId, platform);
  }

  private failureStatus(code: string | null): string {
    if (code === 'platform_not_supported_yet') return 'unconfigured';
    if (code === 'platform_token_expired' || code === 'revoked') return 'revoked';
    if (code === 'platform_scope_missing') return 'read_only';
    if (code === 'platform_unreachable') return 'degraded';
    return 'error';
  }

  private stateMessage(platform: string, status: string, error: string | null): string | null {
    if (status === 'connected') return null;
    if (status === 'pending') return 'المفتاح محفوظ، والتحقق لم يُشغَّل بعد.';
    if (status === 'read_only') return 'الحساب مربوط بصلاحية قراءة فقط: الأرقام بتظهر، وأي تعديل بترفضه المنصة.';
    if (status === 'revoked') return 'صلاحية الوصول انتهت. جدّد الربط من صفحة الاتصالات.';
    if (status === 'degraded') return `المنصة مش بترد الآن. ${error ?? ''}`.trim();
    if (status === 'error') return error ?? 'خطأ غير مصنّف من المنصة.';
    if (platform === 'mock') return 'اربط الحساب التجريبي لتجربة المسار كاملًا.';
    return `مفيش مفتاح مربوط لـ«${platform}». اربط الحساب عشان الأرقام تظهر — لحد ساعتها الأرقام المعروضة من عندنا بس.`;
  }
}

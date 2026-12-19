import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CouponService as CouponEngine } from '@raqeem/coupons';
import type { Database } from '@raqeem/db';
import { newId } from '@raqeem/shared';
import { sql } from 'drizzle-orm';
import { DB } from '../common/tokens';

/**
 * The API's door to the coupon engine. All the rules live in @raqeem/coupons;
 * this class only binds the engine to the request-scoped database handle so the
 * controller stays a thin translation of HTTP into domain calls.
 */
@Injectable()
export class CouponsService {
  readonly engine: CouponEngine;

  constructor(@Inject(DB) private readonly database: Database) {
    this.engine = new CouponEngine(database);
  }

  /**
   * Archive or restore a coupon or a booking.
   *
   * Archive hides the row from the working lists. A hard delete is impossible
   * for anything a redemption points at: the ledger is append-only and its
   * booking reference is ON DELETE RESTRICT, so archive is the one removal that
   * exists for all three tables.
   */
  async setArchived(
    table: 'coupons' | 'bookings',
    adAccountId: string,
    id: string,
    archived: boolean,
    actor: string,
    requestId?: string,
  ) {
    const entityType = table === 'coupons' ? 'coupon' : 'booking';
    const label = table === 'coupons' ? 'coupons' : 'bookings';
    const found = (await this.database.execute(
      sql`select id from ${sql.raw(label)} where id = ${id} and ad_account_id = ${adAccountId} limit 1`,
    )) as unknown as Array<{ id: string }>;
    if (found.length === 0) throw new NotFoundException(`That ${entityType} is not on this account`);

    await this.database.execute(
      sql`update ${sql.raw(label)} set archived_at = ${archived ? sql`now()` : sql`null`}
          where id = ${id} and ad_account_id = ${adAccountId}`,
    );
    await this.database.execute(
      sql`insert into audit_events (id, actor_type, actor_id, action, entity_type, entity_id, ad_account_id, before, after, metadata, request_id)
          values (${newId('aud')}, 'user', ${actor}, ${archived ? `${entityType}.archived` : `${entityType}.restored`},
                  ${entityType}, ${id}, ${adAccountId}, '{}'::jsonb, ${JSON.stringify({ archived })}::jsonb, '{}'::jsonb, ${requestId ?? null})`,
    );
    return { id, archived };
  }
}

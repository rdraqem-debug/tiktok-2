import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { CouponService } from '@raqeem/coupons';
import { createDb, runMigrations, type DbHandle } from '@raqeem/db';
import { startTestDatabase, type TestDatabase } from './helpers/db';

/**
 * The proof that matters: a coupon cannot be redeemed twice, even when two
 * requests hit it in the same millisecond. These run against a real Postgres
 * with the real migrations, because the guarantee comes from the row lock and
 * the unique index, not from the test.
 */

let database: TestDatabase;
let handle: DbHandle;
let service: CouponService;
let accountId: string;

beforeAll(async () => {
  database = await startTestDatabase();
  await runMigrations(database.url);
  // Four connections: the racing redemptions each need one of their own.
  handle = createDb(database.url, { max: 4 });
  service = new CouponService(handle.db);
  accountId = `acct_${randomUUID().slice(0, 8)}`;
  await handle.sql`
    insert into ad_accounts (id, tiktok_advertiser_id, name)
    values (${accountId}, ${`7${Date.now()}`}, 'Coupon integration account')
  `;
}, 180_000);

afterAll(async () => {
  await handle?.close();
  await database?.stop();
});

async function booking(reference: string, overrides: { customerRef?: string; subtotal?: number; market?: string } = {}) {
  return service.createBooking(
    {
      adAccountId: accountId,
      reference,
      customerRef: overrides.customerRef ?? 'customer@example.com',
      market: overrides.market ?? 'SA',
      subtotal: overrides.subtotal ?? 1000,
    },
    'user:test',
  );
}

describe('coupon redemption', () => {
  it('lets exactly one of two simultaneous redemptions through', async () => {
    const code = `ONCE${randomUUID().slice(0, 6).toUpperCase()}`;
    const coupon = await service.createCoupon(
      { adAccountId: accountId, code, name: 'استخدام واحد', kind: 'percent', value: 15, maxUses: 1 },
      'user:test',
    );
    const first = await booking(`BK-${randomUUID().slice(0, 8)}`);
    const second = await booking(`BK-${randomUUID().slice(0, 8)}`);

    // Both calls start before either finishes: this is the race.
    const [a, b] = await Promise.all([
      service.redeem({ adAccountId: accountId, code, bookingId: first.id }, 'user:test'),
      service.redeem({ adAccountId: accountId, code, bookingId: second.id }, 'user:test'),
    ]);

    const outcomes = [a, b];
    const accepted = outcomes.filter((outcome) => outcome.ok);
    const refused = outcomes.filter((outcome) => !outcome.ok);

    expect(accepted).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect(refused[0]?.ok === false ? refused[0].code : null).toBe('exhausted');

    const ledger = await handle.sql<{ count: string }[]>`
      select count(*)::text as count from coupon_redemptions where coupon_id = ${coupon.id}
    `;
    expect(ledger[0]?.count).toBe('1');

    const [row] = await handle.sql<{ redemptions: number }[]>`
      select redemptions from coupons where id = ${coupon.id}
    `;
    expect(row?.redemptions).toBe(1);

    const after = await service.getCoupon(accountId, coupon.id);
    expect(after.usage.redemptions).toBe(1);
    expect(after.usage.remainingUses).toBe(0);

    const audits = await handle.sql<{ count: string }[]>`
      select count(*)::text as count from audit_events
      where action = 'coupon.redeemed' and entity_id = ${coupon.id}
    `;
    expect(audits[0]?.count).toBe('1');
  });

  it('writes the discount into the ledger and onto the booking', async () => {
    const code = `FIXED${randomUUID().slice(0, 6).toUpperCase()}`;
    const coupon = await service.createCoupon(
      {
        adAccountId: accountId,
        code,
        name: 'خصم ثابت',
        kind: 'fixed',
        value: 250,
        minSpend: 500,
        market: 'SA',
        maxUses: 10,
        perCustomerLimit: 2,
      },
      'user:test',
    );
    const target = await booking(`BK-${randomUUID().slice(0, 8)}`, { subtotal: 1000 });

    const outcome = await service.redeem({ adAccountId: accountId, code, bookingId: target.id }, 'user:test');
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error('expected a redemption');
    expect(outcome.redemption.discount).toBe(250);
    expect(outcome.redemption.totalAfter).toBe(750);
    expect(outcome.booking.total).toBe(750);
    expect(outcome.booking.discountTotal).toBe(250);

    const [stored] = await handle.sql<{ total: string; discount_total: string }[]>`
      select total, discount_total from bookings where id = ${target.id}
    `;
    expect(Number(stored?.total)).toBe(750);
    expect(Number(stored?.discount_total)).toBe(250);

    const ledger = await service.listRedemptions(accountId, coupon.id);
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.bookingReference).toBe(target.reference);
    expect(ledger[0]?.redeemedBy).toBe('user:test');
  });

  it('refuses the same coupon twice on the same booking', async () => {
    const code = `SAME${randomUUID().slice(0, 6).toUpperCase()}`;
    await service.createCoupon(
      { adAccountId: accountId, code, name: 'نفس الحجز', kind: 'percent', value: 10, maxUses: 50 },
      'user:test',
    );
    const target = await booking(`BK-${randomUUID().slice(0, 8)}`);

    const first = await service.redeem({ adAccountId: accountId, code, bookingId: target.id }, 'user:test');
    const second = await service.redeem({ adAccountId: accountId, code, bookingId: target.id }, 'user:test');

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    if (second.ok) throw new Error('expected a refusal');
    expect(second.code).toBe('booking_already_redeemed');
  });

  it('enforces the conditions and says which one failed', async () => {
    const code = `LIMIT${randomUUID().slice(0, 6).toUpperCase()}`;
    await service.createCoupon(
      {
        adAccountId: accountId,
        code,
        name: 'شرط عميل',
        kind: 'percent',
        value: 20,
        minSpend: 2000,
        market: 'AE',
        perCustomerLimit: 1,
      },
      'user:test',
    );

    const cheap = await booking(`BK-${randomUUID().slice(0, 8)}`, { subtotal: 300, market: 'SA' });
    const belowMinimum = await service.redeem({ adAccountId: accountId, code, bookingId: cheap.id }, 'user:test');
    expect(belowMinimum.ok).toBe(false);
    if (belowMinimum.ok) throw new Error('expected a refusal');
    expect(belowMinimum.code).toBe('min_spend_not_met');

    const wrongMarket = await booking(`BK-${randomUUID().slice(0, 8)}`, { subtotal: 5000, market: 'SA' });
    const marketRefusal = await service.redeem({ adAccountId: accountId, code, bookingId: wrongMarket.id }, 'user:test');
    expect(marketRefusal.ok).toBe(false);
    if (marketRefusal.ok) throw new Error('expected a refusal');
    expect(marketRefusal.code).toBe('market_not_allowed');

    const rightMarket = await booking(`BK-${randomUUID().slice(0, 8)}`, {
      subtotal: 5000,
      market: 'AE',
      customerRef: 'one@example.com',
    });
    const accepted = await service.redeem({ adAccountId: accountId, code, bookingId: rightMarket.id }, 'user:test');
    expect(accepted.ok).toBe(true);

    const sameCustomer = await booking(`BK-${randomUUID().slice(0, 8)}`, {
      subtotal: 5000,
      market: 'AE',
      customerRef: 'one@example.com',
    });
    const perCustomer = await service.redeem(
      { adAccountId: accountId, code, bookingId: sameCustomer.id },
      'user:test',
    );
    expect(perCustomer.ok).toBe(false);
    if (perCustomer.ok) throw new Error('expected a refusal');
    expect(perCustomer.code).toBe('per_customer_limit');
  });

  it('refuses to edit or delete a ledger row', async () => {
    const [row] = await handle.sql<{ id: string }[]>`select id from coupon_redemptions limit 1`;
    expect(row?.id).toBeTruthy();
    await expect(
      handle.sql`update coupon_redemptions set discount = 0 where id = ${row?.id ?? ''}`,
    ).rejects.toThrow(/append-only/);
    await expect(
      handle.sql`delete from coupon_redemptions where id = ${row?.id ?? ''}`,
    ).rejects.toThrow(/append-only/);
  });
});

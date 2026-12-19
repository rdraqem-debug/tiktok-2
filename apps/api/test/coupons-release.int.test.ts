import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { CouponService } from '@raqeem/coupons';
import { createDb, runMigrations, type DbHandle } from '@raqeem/db';
import { startTestDatabase, type TestDatabase } from './helpers/db';

/**
 * The cancellation rule, and the log that carries it.
 *
 * A use returns to the coupon only when the booking is cancelled before it is
 * ticketed. After ticketing the use stays spent. The ledger row is never edited
 * (its trigger refuses that), so both outcomes are events with their reason.
 */

let database: TestDatabase;
let handle: DbHandle;
let service: CouponService;
let accountId: string;

beforeAll(async () => {
  database = await startTestDatabase();
  await runMigrations(database.url);
  handle = createDb(database.url, { max: 4 });
  service = new CouponService(handle.db);
  accountId = `acct_${randomUUID().slice(0, 8)}`;
  await handle.sql`
    insert into ad_accounts (id, tiktok_advertiser_id, name)
    values (${accountId}, ${`8${Date.now()}`}, 'Coupon release account')
  `;
}, 180_000);

afterAll(async () => {
  await handle?.close();
  await database?.stop();
});

async function booking(reference: string, customerRef = 'customer@example.com', subtotal = 1000) {
  return service.createBooking({ adAccountId: accountId, reference, customerRef, market: 'SA', subtotal }, 'user:test');
}

describe('cancellation and the coupon use', () => {
  it('returns the use when the booking is cancelled before ticketing', async () => {
    const code = `EARLY${randomUUID().slice(0, 5).toUpperCase()}`;
    const coupon = await service.createCoupon(
      { adAccountId: accountId, code, name: 'قبل الإصدار', kind: 'percent', value: 10, maxUses: 1 },
      'user:test',
    );

    const firstBooking = await booking(`BK-${randomUUID().slice(0, 8)}`);
    const redeemed = await service.redeem({ adAccountId: accountId, code, bookingId: firstBooking.id }, 'user:test');
    expect(redeemed.ok).toBe(true);

    let current = await service.getCoupon(accountId, coupon.id);
    expect(current.usage.redemptions).toBe(1);
    expect(current.usage.remainingUses).toBe(0);

    const cancelled = await service.cancelBooking(
      { adAccountId: accountId, bookingId: firstBooking.id, reason: 'العميل ألغى قبل الإصدار' },
      'user:test',
    );
    expect(cancelled.ok).toBe(true);
    if (!cancelled.ok) throw new Error('expected a cancellation');
    expect(cancelled.released).toEqual([code]);
    expect(cancelled.keptSpent).toEqual([]);

    current = await service.getCoupon(accountId, coupon.id);
    expect(current.usage.redemptions).toBe(0);
    expect(current.usage.remainingUses).toBe(1);

    const [counter] = await handle.sql<{ redemptions: number }[]>`
      select redemptions from coupons where id = ${coupon.id}
    `;
    expect(counter?.redemptions).toBe(0);

    // The ledger row is still there: it was written, and it is never deleted.
    const ledger = await service.listRedemptions(accountId, coupon.id);
    expect(ledger).toHaveLength(1);

    const events = await service.listEvents(accountId, coupon.id);
    const release = events.find((event) => event.type === 'released');
    expect(release?.reason).toContain('قبل إصدار التذكرة');
    expect(release?.redemptionId).toBe(ledger[0]?.id);

    // And the freed use is usable again by a different booking.
    const secondBooking = await booking(`BK-${randomUUID().slice(0, 8)}`);
    const again = await service.redeem({ adAccountId: accountId, code, bookingId: secondBooking.id }, 'user:test');
    expect(again.ok).toBe(true);
  });

  it('keeps the use spent when the booking is cancelled after ticketing', async () => {
    const code = `LATE${randomUUID().slice(0, 5).toUpperCase()}`;
    const coupon = await service.createCoupon(
      { adAccountId: accountId, code, name: 'بعد الإصدار', kind: 'fixed', value: 100, maxUses: 5 },
      'user:test',
    );

    const target = await booking(`BK-${randomUUID().slice(0, 8)}`);
    const redeemed = await service.redeem({ adAccountId: accountId, code, bookingId: target.id }, 'user:test');
    expect(redeemed.ok).toBe(true);

    const ticketed = await service.markTicketed(accountId, target.id, 'user:test');
    expect(ticketed.ticketedAt).not.toBeNull();

    const cancelled = await service.cancelBooking(
      { adAccountId: accountId, bookingId: target.id, reason: 'أُلغي بعد إصدار التذكرة' },
      'user:test',
    );
    expect(cancelled.ok).toBe(true);
    if (!cancelled.ok) throw new Error('expected a cancellation');
    expect(cancelled.released).toEqual([]);
    expect(cancelled.keptSpent).toEqual([code]);
    expect(cancelled.rule).toContain('مستهلكًا');

    const current = await service.getCoupon(accountId, coupon.id);
    expect(current.usage.redemptions).toBe(1);
    expect(current.usage.remainingUses).toBe(4);

    const events = await service.listEvents(accountId, coupon.id);
    const kept = events.find((event) => event.type === 'kept_spent');
    expect(kept?.reason).toContain('بعد إصدار التذكرة');
  });

  it('refuses to cancel the same booking twice', async () => {
    const target = await booking(`BK-${randomUUID().slice(0, 8)}`);
    const first = await service.cancelBooking({ adAccountId: accountId, bookingId: target.id }, 'user:test');
    expect(first.ok).toBe(true);
    const second = await service.cancelBooking({ adAccountId: accountId, bookingId: target.id }, 'user:test');
    expect(second.ok).toBe(false);
    if (second.ok) throw new Error('expected a refusal');
    expect(second.code).toBe('booking_already_cancelled');
  });

  it('reconciles a drifted counter from the ledger and logs the correction', async () => {
    const code = `RECON${randomUUID().slice(0, 5).toUpperCase()}`;
    const coupon = await service.createCoupon(
      { adAccountId: accountId, code, name: 'مطابقة', kind: 'percent', value: 5, maxUses: 100 },
      'user:test',
    );
    const target = await booking(`BK-${randomUUID().slice(0, 8)}`);
    await service.redeem({ adAccountId: accountId, code, bookingId: target.id }, 'user:test');

    // Make the cache lie, the way a lost write or a manual edit would.
    await handle.sql`update coupons set redemptions = 42 where id = ${coupon.id}`;

    const report = await service.reconcile(accountId, 'user:test');
    const drift = report.drifted.find((row) => row.couponId === coupon.id);
    expect(drift).toBeDefined();
    expect(drift?.cached).toBe(42);
    expect(drift?.actual).toBe(1);
    expect(report.fixed).toBeGreaterThanOrEqual(1);

    const [counter] = await handle.sql<{ redemptions: number }[]>`
      select redemptions from coupons where id = ${coupon.id}
    `;
    expect(counter?.redemptions).toBe(1);

    const events = await service.listEvents(accountId, coupon.id);
    const correction = events.find((event) => event.type === 'reconciled');
    expect(correction?.reason).toContain('42');

    // A second pass finds nothing to fix.
    const clean = await service.reconcile(accountId, 'user:test');
    expect(clean.fixed).toBe(0);
  });

  it('refuses to edit or delete an event', async () => {
    const [row] = await handle.sql<{ id: string }[]>`select id from coupon_events limit 1`;
    expect(row?.id).toBeTruthy();
    await expect(handle.sql`update coupon_events set reason = 'x' where id = ${row?.id ?? ''}`).rejects.toThrow(
      /append-only/,
    );
    await expect(handle.sql`delete from coupon_events where id = ${row?.id ?? ''}`).rejects.toThrow(/append-only/);
  });
});

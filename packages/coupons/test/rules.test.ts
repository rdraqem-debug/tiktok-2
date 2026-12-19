import { describe, expect, it } from 'vitest';
import { checkCoupon, discountFor, round2, type RedemptionContext } from '../src/rules';
import type { Coupon } from '../src/types';

function coupon(overrides: Partial<Coupon> = {}, rules: Partial<Coupon['rules']> = {}): Coupon {
  return {
    id: 'cpn_1',
    adAccountId: 'acct_1',
    code: 'RAQEEM15',
    name: 'خصم 15%',
    kind: 'percent',
    value: 15,
    status: 'active',
    freeItemName: null,
    rules: {
      minSpend: null,
      market: null,
      customerRef: null,
      validFrom: null,
      validUntil: null,
      maxUses: null,
      perCustomerLimit: null,
      ...rules,
    },
    createdAt: '2026-12-18T12:00:00.000Z',
    createdBy: 'user:demo@raqeem.sa',
    ...overrides,
  };
}

function context(overrides: Partial<RedemptionContext> = {}): RedemptionContext {
  return {
    now: new Date('2026-12-18T19:00:00.000Z'),
    booking: { market: 'SA', customerRef: 'c@example.com', subtotal: 1000, status: 'confirmed' },
    usage: { total: 0, byCustomer: 0 },
    bookingAlreadyRedeemed: false,
    ...overrides,
  };
}

describe('coupon conditions', () => {
  it('allows a coupon with no conditions', () => {
    expect(checkCoupon(coupon(), context())).toBeNull();
  });

  it('refuses a paused coupon', () => {
    expect(checkCoupon(coupon({ status: 'paused' }), context())?.code).toBe('coupon_paused');
  });

  it('refuses before the start and after the end', () => {
    const rules = { validFrom: '2026-12-19T00:00:00.000Z', validUntil: '2026-12-20T00:00:00.000Z' };
    expect(checkCoupon(coupon({}, rules), context())?.code).toBe('not_started');
    const later = context({ now: new Date('2026-12-21T00:00:00.000Z') });
    expect(checkCoupon(coupon({}, rules), later)?.code).toBe('expired');
  });

  it('refuses once the maximum number of uses is reached', () => {
    const used = context({ usage: { total: 3, byCustomer: 1 } });
    expect(checkCoupon(coupon({}, { maxUses: 3 }), used)?.code).toBe('exhausted');
    const notYet = context({ usage: { total: 2, byCustomer: 1 } });
    expect(checkCoupon(coupon({}, { maxUses: 3 }), notYet)).toBeNull();
  });

  it('refuses a customer over their own limit', () => {
    const used = context({ usage: { total: 5, byCustomer: 1 } });
    expect(checkCoupon(coupon({}, { perCustomerLimit: 1 }), used)?.code).toBe('per_customer_limit');
  });

  it('refuses below the minimum spend, another market and another customer', () => {
    expect(checkCoupon(coupon({}, { minSpend: 1500 }), context())?.code).toBe('min_spend_not_met');
    expect(checkCoupon(coupon({}, { market: 'AE' }), context())?.code).toBe('market_not_allowed');
    expect(checkCoupon(coupon({}, { customerRef: 'other@example.com' }), context())?.code).toBe(
      'customer_not_allowed',
    );
  });

  it('refuses a cancelled booking and a booking that already used the coupon', () => {
    expect(
      checkCoupon(coupon(), context({ booking: { market: 'SA', customerRef: 'c', subtotal: 10, status: 'cancelled' } }))
        ?.code,
    ).toBe('booking_cancelled');
    expect(checkCoupon(coupon(), context({ bookingAlreadyRedeemed: true }))?.code).toBe(
      'booking_already_redeemed',
    );
  });
});

describe('discount maths', () => {
  it('takes a share of the subtotal', () => {
    expect(discountFor(coupon({ kind: 'percent', value: 15 }), 1000)).toBe(150);
    expect(discountFor(coupon({ kind: 'percent', value: 33.3 }), 199)).toBe(66.27);
  });

  it('never discounts more than the subtotal', () => {
    expect(discountFor(coupon({ kind: 'fixed', value: 500 }), 200)).toBe(200);
    expect(discountFor(coupon({ kind: 'free_item', value: 120 }), 80)).toBe(80);
  });

  it('takes a fixed amount or the price of a free item', () => {
    expect(discountFor(coupon({ kind: 'fixed', value: 50 }), 400)).toBe(50);
    expect(discountFor(coupon({ kind: 'free_item', value: 120 }), 400)).toBe(120);
  });

  it('rounds to two decimals', () => {
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(discountFor(coupon({ kind: 'percent', value: 12.5 }), 999.99)).toBe(125);
  });
});

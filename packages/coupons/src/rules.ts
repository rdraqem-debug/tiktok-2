import type { Coupon, Refusal, RefusalCode } from './types';

/** Rounds money to the fils/cents we store, so 12.345 becomes 12.35. */
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** What a redemption is checked against: the booking, the ledger, the clock. */
export interface RedemptionContext {
  now: Date;
  booking: {
    market: string;
    customerRef: string;
    subtotal: number;
    status: 'confirmed' | 'cancelled';
  };
  /** Counted from the ledger inside the same transaction as the write. */
  usage: {
    total: number;
    byCustomer: number;
  };
  /** True when this booking already carries a redemption of this coupon. */
  bookingAlreadyRedeemed: boolean;
}

function refuse(code: RefusalCode, reason: string): Refusal {
  return { ok: false, code, reason };
}

function time(value: string | null): number | null {
  if (!value) return null;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Every condition a coupon carries, checked in one place, in an order that
 * reports the most useful reason first. Pure: no database, no clock of its own,
 * so the same function runs in the API, in a test and in the console.
 */
export function checkCoupon(coupon: Coupon, context: RedemptionContext): Refusal | null {
  if (coupon.status !== 'active') {
    return refuse('coupon_paused', `Coupon ${coupon.code} is paused`);
  }

  const from = time(coupon.rules.validFrom);
  const until = time(coupon.rules.validUntil);
  const at = context.now.getTime();
  if (from !== null && at < from) {
    return refuse('not_started', `Coupon ${coupon.code} starts at ${coupon.rules.validFrom}`);
  }
  if (until !== null && at > until) {
    return refuse('expired', `Coupon ${coupon.code} expired at ${coupon.rules.validUntil}`);
  }

  if (context.booking.status !== 'confirmed') {
    return refuse('booking_cancelled', 'A cancelled booking cannot carry a coupon');
  }
  if (context.bookingAlreadyRedeemed) {
    return refuse('booking_already_redeemed', 'This booking already used this coupon');
  }

  const maxUses = coupon.rules.maxUses;
  if (maxUses !== null && context.usage.total >= maxUses) {
    return refuse('exhausted', `Coupon ${coupon.code} reached its limit of ${maxUses} uses`);
  }

  const perCustomer = coupon.rules.perCustomerLimit;
  if (perCustomer !== null && context.usage.byCustomer >= perCustomer) {
    return refuse(
      'per_customer_limit',
      `This customer already used ${coupon.code} ${context.usage.byCustomer} time(s), limit ${perCustomer}`,
    );
  }

  if (coupon.rules.customerRef && coupon.rules.customerRef !== context.booking.customerRef) {
    return refuse('customer_not_allowed', `Coupon ${coupon.code} belongs to another customer`);
  }

  const minSpend = coupon.rules.minSpend;
  if (minSpend !== null && context.booking.subtotal < minSpend) {
    return refuse(
      'min_spend_not_met',
      `The booking subtotal ${context.booking.subtotal} is below the minimum ${minSpend}`,
    );
  }

  const market = coupon.rules.market;
  if (market && market.toUpperCase() !== context.booking.market.toUpperCase()) {
    return refuse('market_not_allowed', `Coupon ${coupon.code} is limited to ${market}`);
  }

  return null;
}

/**
 * The discount a coupon takes off a subtotal. Never more than the subtotal:
 * a fixed coupon larger than the order makes the order free, not negative.
 * A free-item coupon carries the item's price as its value, so the same cap
 * applies.
 */
export function discountFor(coupon: Coupon, subtotal: number): number {
  const value = round2(coupon.value);
  if (coupon.kind === 'percent') {
    return round2(Math.min(subtotal, (subtotal * value) / 100));
  }
  return round2(Math.min(subtotal, value));
}

/** One line a human can read in the table, built from the rules. */
export function describeCoupon(coupon: Coupon): string {
  const parts: string[] = [];
  if (coupon.rules.minSpend !== null) parts.push(`min ${coupon.rules.minSpend}`);
  if (coupon.rules.market) parts.push(coupon.rules.market);
  if (coupon.rules.customerRef) parts.push(`customer ${coupon.rules.customerRef}`);
  if (coupon.rules.maxUses !== null) parts.push(`max ${coupon.rules.maxUses} uses`);
  if (coupon.rules.perCustomerLimit !== null) parts.push(`${coupon.rules.perCustomerLimit}/customer`);
  if (coupon.rules.validUntil) parts.push(`until ${coupon.rules.validUntil.slice(0, 10)}`);
  return parts.join(' · ');
}

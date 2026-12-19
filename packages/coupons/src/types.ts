/**
 * The coupon domain, in plain types with no framework in them.
 *
 * The shape is borrowed from two projects we studied and none of their code:
 * pretix vouchers give the redemption budget (max_usages, redeemed, valid_until,
 * price_mode) and Vendure promotions give the split between conditions and the
 * action a condition unlocks. Everything here is written by us.
 */

/** A discount is a share of the order, a fixed amount, or one free item. */
export type DiscountKind = 'percent' | 'fixed' | 'free_item';

/** Only two states are ours: TikTok's own campaign states do not apply here. */
export type CouponStatus = 'active' | 'paused';

/** Every restriction a coupon can carry. `null` means "no restriction". */
export interface CouponRules {
  /** The booking subtotal must be at least this much. */
  minSpend: number | null;
  /** The booking must be in this market, as a two-letter country code. */
  market: string | null;
  /** Only this customer may use the coupon. */
  customerRef: string | null;
  validFrom: string | null;
  validUntil: string | null;
  /** How many times the coupon may be redeemed in total. */
  maxUses: number | null;
  /** How many times one customer may redeem it. */
  perCustomerLimit: number | null;
}

export interface Coupon {
  id: string;
  adAccountId: string;
  code: string;
  name: string;
  kind: DiscountKind;
  value: number;
  status: CouponStatus;
  freeItemName: string | null;
  rules: CouponRules;
  createdAt: string;
  createdBy: string | null;
  /** Archived rows stay in the table and disappear from the working lists. */
  archivedAt: string | null;
}

/** Usage is never stored as the truth: it is counted from the ledger. */
export interface CouponUsage {
  redemptions: number;
  discountTotal: number;
  /** null when the coupon has no cap. */
  remainingUses: number | null;
}

export interface CouponWithUsage extends Coupon {
  usage: CouponUsage;
}

/** What a coupon is applied to. A booking exists before a coupon is redeemed. */
export interface Booking {
  id: string;
  adAccountId: string;
  reference: string;
  customerRef: string;
  market: string;
  currency: string;
  subtotal: number;
  discountTotal: number;
  total: number;
  status: 'confirmed' | 'cancelled';
  /** Set when the ticket is issued. From then on a cancellation keeps the use spent. */
  ticketedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  createdBy: string | null;
  archivedAt: string | null;
}

/** One row of the append-only ledger. Written once, never updated. */
export interface Redemption {
  id: string;
  couponId: string;
  couponCode: string;
  bookingId: string;
  bookingReference: string;
  customerRef: string;
  currency: string;
  subtotal: number;
  discount: number;
  totalAfter: number;
  redeemedBy: string;
  redeemedAt: string;
  requestId: string | null;
}

/** Why a redemption was refused. The web layer turns these into Arabic copy. */
export type RefusalCode =
  | 'coupon_not_found'
  | 'coupon_paused'
  | 'not_started'
  | 'expired'
  | 'exhausted'
  | 'per_customer_limit'
  | 'min_spend_not_met'
  | 'market_not_allowed'
  | 'customer_not_allowed'
  | 'booking_not_found'
  | 'booking_cancelled'
  | 'booking_already_redeemed';

export type Refusal = { ok: false; code: RefusalCode; reason: string };

export type RedeemOutcome =
  | { ok: true; redemption: Redemption; booking: Booking }
  | Refusal;

export interface CreateCouponInput {
  adAccountId: string;
  code: string;
  name: string;
  kind: DiscountKind;
  value: number;
  freeItemName?: string | null;
  minSpend?: number | null;
  market?: string | null;
  customerRef?: string | null;
  validFrom?: string | null;
  validUntil?: string | null;
  maxUses?: number | null;
  perCustomerLimit?: number | null;
}

export interface CreateBookingInput {
  adAccountId: string;
  reference: string;
  customerRef: string;
  market: string;
  subtotal: number;
  currency?: string;
}

export interface RedeemInput {
  adAccountId: string;
  code: string;
  bookingId: string;
}

/** The four things that can happen to a coupon, in one append-only log. */
export type CouponEventType = 'redeemed' | 'released' | 'kept_spent' | 'reconciled';

export interface CouponEvent {
  id: string;
  couponId: string;
  couponCode: string | null;
  redemptionId: string | null;
  bookingId: string | null;
  bookingReference: string | null;
  type: CouponEventType;
  reason: string;
  actor: string;
  requestId: string | null;
  createdAt: string;
}

/** What cancelling a booking did to the coupon use it carried. */
export type CancelOutcome =
  | { ok: true; booking: Booking; released: string[]; keptSpent: string[]; rule: string }
  | { ok: false; code: 'booking_not_found' | 'booking_already_cancelled'; reason: string };

export interface ReconcileDrift {
  couponId: string;
  code: string;
  cached: number;
  actual: number;
}

/** What a reconciliation pass found, and what it corrected. */
export interface ReconcileReport {
  checked: number;
  fixed: number;
  drifted: ReconcileDrift[];
}

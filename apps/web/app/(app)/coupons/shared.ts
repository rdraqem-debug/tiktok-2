/** Values and words both the server pages and the client islands use. */

export const ACCOUNT_ID = process.env.NEXT_PUBLIC_DEMO_ACCOUNT_ID ?? 'acct_ksa_demo';

export interface CouponUsageView {
  redemptions: number;
  discountTotal: number;
  remainingUses: number | null;
}

export interface CouponView {
  id: string;
  code: string;
  name: string;
  kind: 'percent' | 'fixed' | 'free_item';
  value: number;
  status: 'active' | 'paused';
  freeItemName: string | null;
  rules: {
    minSpend: number | null;
    market: string | null;
    customerRef: string | null;
    validFrom: string | null;
    validUntil: string | null;
    maxUses: number | null;
    perCustomerLimit: number | null;
  };
  createdAt: string;
  createdBy: string | null;
  archivedAt: string | null;
  usage: CouponUsageView;
}

export interface RedemptionView {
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

export interface BookingView {
  id: string;
  reference: string;
  customerRef: string;
  market: string;
  currency: string;
  subtotal: number;
  discountTotal: number;
  total: number;
  status: 'confirmed' | 'cancelled';
  createdAt: string;
}

/** The discount, written the way the coupon was defined. */
export function discountLabel(coupon: CouponView): string {
  if (coupon.kind === 'percent') return `${coupon.value}%`;
  if (coupon.kind === 'free_item') return `${coupon.freeItemName ?? 'صنف'} مجانًا`;
  return `${coupon.value.toLocaleString('ar-EG')} ر.س`;
}

/** The conditions, in one line, for the table. */
export function conditionsLabel(coupon: CouponView): string {
  const parts: string[] = [];
  if (coupon.rules.minSpend !== null) parts.push(`أقل قيمة ${coupon.rules.minSpend}`);
  if (coupon.rules.market) parts.push(`سوق ${coupon.rules.market}`);
  if (coupon.rules.customerRef) parts.push('لعميل واحد');
  if (coupon.rules.perCustomerLimit !== null) parts.push(`${coupon.rules.perCustomerLimit} لكل عميل`);
  if (coupon.rules.validFrom) parts.push(`من ${coupon.rules.validFrom.slice(0, 10)}`);
  if (coupon.rules.validUntil) parts.push(`إلى ${coupon.rules.validUntil.slice(0, 10)}`);
  return parts.length > 0 ? parts.join(' · ') : 'بلا شروط';
}

/** Why a redemption was refused, in the words a person reads. */
export const REFUSAL_LABELS: Record<string, string> = {
  coupon_not_found: 'الكود غير موجود على هذا الحساب',
  coupon_paused: 'الكوبون موقوف',
  not_started: 'الكوبون لم يبدأ بعد',
  expired: 'الكوبون منتهي',
  exhausted: 'الكوبون استهلك كل استخداماته',
  per_customer_limit: 'هذا العميل وصل لحد استخداماته من الكوبون',
  min_spend_not_met: 'قيمة الحجز أقل من الحد الأدنى للكوبون',
  market_not_allowed: 'الكوبون لسوق آخر',
  customer_not_allowed: 'الكوبون مخصص لعميل آخر',
  booking_not_found: 'الحجز غير موجود',
  booking_cancelled: 'الحجز ملغي',
  booking_already_redeemed: 'هذا الحجز استخدم الكوبون من قبل',
};

/** One row of the coupon's own log, as the API returns it. */
export interface CouponEventView {
  id: string;
  couponId: string;
  couponCode: string | null;
  redemptionId: string | null;
  bookingId: string | null;
  bookingReference: string | null;
  type: 'redeemed' | 'released' | 'kept_spent' | 'reconciled';
  reason: string;
  actor: string;
  requestId: string | null;
  createdAt: string;
}

/** What each event means, in the words a person reads. */
export const EVENT_LABELS: Record<CouponEventView['type'], string> = {
  redeemed: 'استُخدم',
  released: 'عاد للكوبون',
  kept_spent: 'بقي مستهلكًا',
  reconciled: 'تصحيح مطابقة',
};

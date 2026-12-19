import { cookies } from 'next/headers';
import { activeAccount } from '@/lib/api';
import type { BookingView, CouponEventView, CouponView, RedemptionView } from './shared';

/**
 * Reads for the coupon screens. They go to the API over the compose network
 * with the session cookie forwarded, the same way the other pages read, so the
 * numbers on screen come from the tables and never from a fixture.
 */
const INTERNAL = process.env.API_INTERNAL_URL ?? 'http://localhost:3000';
async function getJson<T>(path: string): Promise<T | null> {
  try {
    const cookieHeader = (await cookies()).toString();
    const response = await fetch(`${INTERNAL}${path}`, {
      headers: { cookie: cookieHeader, accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export async function loadCoupons(includeArchived = false): Promise<CouponView[]> {
  const query = includeArchived ? '?includeArchived=true' : '';
  return (await getJson<CouponView[]>(`/accounts/${(await activeAccount()).id}/coupon-usage${query}`)) ?? [];
}

export async function loadCoupon(
  couponId: string,
): Promise<{ coupon: CouponView; redemptions: RedemptionView[]; events: CouponEventView[] } | null> {
  return getJson<{ coupon: CouponView; redemptions: RedemptionView[]; events: CouponEventView[] }>(
    `/accounts/${(await activeAccount()).id}/coupons/${couponId}`,
  );
}

export async function loadBookings(): Promise<BookingView[]> {
  return (await getJson<BookingView[]>(`/accounts/${(await activeAccount()).id}/bookings?limit=50`)) ?? [];
}

'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAccountId } from '@/components/account-provider';
import { REFUSAL_LABELS, type BookingView } from '../shared';

const field =
  'h-9 w-full rounded-[9px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 text-[12px]';
const label = 'flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]';

type RedeemResult =
  | { ok: true; discount: number; totalAfter: number; bookingReference: string }
  | { ok: false; message: string };

/**
 * The two writes a coupon needs, against the real endpoints: make a booking,
 * then redeem the coupon on it. The refusal the server sends is shown as it is,
 * because that reason is the whole point of the system.
 */
export function RedeemPanel({ couponCode, bookings }: { couponCode: string; bookings: BookingView[] }) {
  const accountId = useAccountId();
  const router = useRouter();
  const [selected, setSelected] = useState(bookings[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RedeemResult | null>(null);
  const [bookingError, setBookingError] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const reference = String(form.get('reference') ?? '').trim();
          const customerRef = String(form.get('customerRef') ?? '').trim();
          const market = String(form.get('market') ?? 'SA');
          const subtotal = Number(form.get('subtotal'));
          setBusy(true);
          setBookingError(null);
          try {
            const response = await fetch(`/api/accounts/${accountId}/bookings`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ reference, customerRef, market, subtotal }),
            });
            if (!response.ok) {
              const payload = (await response.json().catch(() => null)) as
                | { error?: { message?: string } }
                | null;
              setBookingError(payload?.error?.message ?? `HTTP ${response.status}`);
              return;
            }
            const created = (await response.json()) as BookingView;
            setSelected(created.id);
            (event.target as HTMLFormElement).reset();
            router.refresh();
          } catch {
            setBookingError('تعذر الوصول للخادم');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <label className={label}>
            رقم الحجز
            <input name="reference" required maxLength={60} placeholder="BK-1024" className={field} dir="ltr" />
          </label>
          <label className={label}>
            العميل
            <input name="customerRef" required maxLength={200} placeholder="c@example.com" className={field} dir="ltr" />
          </label>
          <label className={label}>
            السوق
            <select name="market" className={field} defaultValue="SA">
              <option value="SA">السعودية SA</option>
              <option value="AE">الإمارات AE</option>
              <option value="EG">مصر EG</option>
            </select>
          </label>
          <label className={label}>
            قيمة الحجز
            <input name="subtotal" required type="number" step="0.01" min="0.01" className={field} dir="ltr" />
          </label>
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" variant="outline" disabled={busy}>
            {busy ? '...' : 'أنشئ الحجز'}
          </Button>
          {bookingError ? <span className="text-[11px] text-[color:var(--color-danger)]">{bookingError}</span> : null}
        </div>
      </form>

      <form
        className="flex flex-wrap items-end gap-2 border-t border-[color:var(--color-line)] pt-3"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setResult(null);
          try {
            const response = await fetch(`/api/accounts/${accountId}/redemptions`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ code: couponCode, bookingId: selected }),
            });
            const payload = (await response.json().catch(() => null)) as
              | { ok?: boolean; code?: string; reason?: string; redemption?: { discount: number; totalAfter: number; bookingReference: string } }
              | null;
            if (!response.ok) {
              setResult({ ok: false, message: `HTTP ${response.status}` });
              return;
            }
            if (payload?.ok && payload.redemption) {
              setResult({
                ok: true,
                discount: payload.redemption.discount,
                totalAfter: payload.redemption.totalAfter,
                bookingReference: payload.redemption.bookingReference,
              });
              router.refresh();
            } else {
              setResult({
                ok: false,
                message: REFUSAL_LABELS[payload?.code ?? ''] ?? payload?.reason ?? 'استخدام مرفوض',
              });
            }
          } catch {
            setResult({ ok: false, message: 'تعذر الوصول للخادم' });
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className={`${label} min-w-[260px] flex-1`}>
          الحجز الذي يستخدم {couponCode}
          <select className={field} value={selected} onChange={(event) => setSelected(event.target.value)}>
            {bookings.length === 0 ? <option value="">لا توجد حجوزات بعد</option> : null}
            {bookings.map((booking) => (
              <option key={booking.id} value={booking.id}>
                {booking.reference} — {booking.customerRef} — {booking.subtotal.toLocaleString('ar-EG')} {booking.currency}
                {booking.discountTotal > 0 ? ' (مستخدم)' : ''}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" size="sm" disabled={busy || !selected}>
          {busy ? '...' : 'استخدم الكوبون'}
        </Button>
        {result ? (
          <span
            className={`text-[11px] ${
              result.ok ? 'text-[color:var(--color-ok)]' : 'text-[color:var(--color-danger)]'
            }`}
          >
            {result.ok
              ? `تم — خصم ${result.discount.toLocaleString('ar-EG')}، الإجمالي ${result.totalAfter.toLocaleString('ar-EG')} على ${result.bookingReference}`
              : `مرفوض: ${result.message}`}
          </span>
        ) : null}
      </form>
    </div>
  );
}

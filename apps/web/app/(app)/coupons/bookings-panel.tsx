'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ArchiveButton } from '@/components/archive-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { BookingRow } from '@/lib/types';

/** The booking columns the coupon screens read; the shared row type predates ticketing. */
type BookingView = BookingRow & { ticketedAt?: string | null; cancelledAt?: string | null };

type Json = Record<string, unknown>;

/**
 * Bookings and redemption: the two coupon writes that had no control.
 *
 * A booking is our own record (reference, customer, market, subtotal), and a
 * redemption applies one coupon code to it. Both stay local: nothing reaches
 * TikTok and nothing charges a card. The server re-checks every condition, so
 * a refusal comes back with its reason and is shown as-is instead of a generic
 * failure.
 */
export function BookingsPanel({ accountId, bookings }: { accountId: string; bookings: BookingView[] }) {
  const router = useRouter();
  const [reference, setReference] = useState('');
  const [customerRef, setCustomerRef] = useState('');
  const [market, setMarket] = useState('SA');
  const [subtotal, setSubtotal] = useState('');
  const [currency, setCurrency] = useState('SAR');
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function post(path: string, body: unknown): Promise<Json | null> {
    const response = await fetch(`/api/accounts/${accountId}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => null)) as Json | null;
    if (!response.ok) {
      const detail = payload?.error;
      const message =
        detail && typeof detail === 'object' ? String((detail as Json).message ?? '') : 'تعذّر الحفظ';
      throw new Error(message || 'تعذّر الحفظ');
    }
    return payload;
  }

  async function createBooking() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const booking = await post('/bookings', {
        reference: reference.trim(),
        customerRef: customerRef.trim(),
        market: market.trim().toUpperCase(),
        subtotal: Number(subtotal),
        currency: currency.trim().toUpperCase(),
      });
      setNotice(`أُنشئ الحجز ${String(booking?.reference ?? reference)}`);
      setReference('');
      setCustomerRef('');
      setSubtotal('');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إنشاء الحجز');
    } finally {
      setBusy(false);
    }
  }

  async function ticket(bookingId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const booking = await post(`/bookings/${bookingId}/ticket`, {});
      setNotice(`صدر تذكرة الحجز ${String(booking?.reference ?? '')} — بعد الإصدار لا يعود الكوبون عند الإلغاء`);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إصدار التذكرة');
    } finally {
      setBusy(false);
    }
  }

  async function cancel(bookingId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const outcome = await post(`/bookings/${bookingId}/cancel`, { reason: 'أُلغي من شاشة الكوبونات' });
      if (outcome?.ok === false) {
        setError(String(outcome.reason ?? 'تعذّر الإلغاء'));
        return;
      }
      const released = (outcome?.released ?? []) as string[];
      const kept = (outcome?.keptSpent ?? []) as string[];
      setNotice(
        released.length > 0
          ? `أُلغي الحجز، وعاد الكوبون ${released.join('، ')} للاستخدام`
          : kept.length > 0
            ? `أُلغي الحجز بعد إصدار التذكرة، والكوبون ${kept.join('، ')} بقي مستهلكًا`
            : 'أُلغي الحجز',
      );
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إلغاء الحجز');
    } finally {
      setBusy(false);
    }
  }

  async function redeem(bookingId: string) {
    const code = (codes[bookingId] ?? '').trim();
    if (!code) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const outcome = await post('/redemptions', { code, bookingId });
      if (outcome?.ok === false) {
        setError(`${String(outcome.code ?? 'مرفوض')}: ${String(outcome.reason ?? '')}`);
        return;
      }
      const redemption = (outcome?.redemption ?? {}) as Json;
      setNotice(`استُخدم ${code} — الخصم ${String(redemption.discount ?? 0)}`);
      setCodes((current) => ({ ...current, [bookingId]: '' }));
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر استخدام الكوبون');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>الحجوزات ({bookings.length})</CardTitle>
        <span className="text-[11px] text-[color:var(--color-muted)]">
          الحجز سجلنا الداخلي، والكوبون يُستخدم مرة واحدة على حجز واحد بعد فحص شروطه على الخادم
        </span>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
            مرجع الحجز
            <input
              aria-label="مرجع الحجز"
              className="w-36 rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[12px]"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              maxLength={60}
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
            العميل
            <input
              aria-label="مرجع العميل"
              className="w-44 rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[12px]"
              value={customerRef}
              onChange={(event) => setCustomerRef(event.target.value)}
              maxLength={200}
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
            السوق
            <input
              aria-label="السوق"
              className="w-16 rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[12px]"
              value={market}
              onChange={(event) => setMarket(event.target.value.toUpperCase().slice(0, 2))}
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
            قبل الخصم
            <input
              aria-label="المبلغ قبل الخصم"
              inputMode="decimal"
              className="w-24 rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[12px]"
              value={subtotal}
              onChange={(event) => setSubtotal(event.target.value.replace(/[^0-9.]/g, ''))}
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
            العملة
            <input
              aria-label="العملة"
              className="w-16 rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[12px]"
              value={currency}
              onChange={(event) => setCurrency(event.target.value.toUpperCase().slice(0, 3))}
            />
          </label>
          <Button
            size="sm"
            disabled={busy || reference.trim() === '' || customerRef.trim() === '' || subtotal === ''}
            onClick={() => void createBooking()}
          >
            أنشئ حجزًا
          </Button>
        </div>
        {notice ? <p className="text-[11px] text-[color:var(--color-accent)]">{notice}</p> : null}
        {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">المرجع</th>
                <th className="px-4 py-2 font-medium">العميل</th>
                <th className="px-4 py-2 font-medium">السوق</th>
                <th className="px-4 py-2 font-medium">قبل الخصم</th>
                <th className="px-4 py-2 font-medium">الخصم</th>
                <th className="px-4 py-2 font-medium">الإجمالي</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium">أُنشئ</th>
                <th className="px-4 py-2 font-medium">استخدم كوبونًا</th>
                <th className="px-4 py-2 font-medium">التذكرة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {bookings.map((booking) => (
                <tr key={booking.id}>
                  <td className="tabular px-4 py-2 font-medium">{booking.reference}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{booking.customerRef}</td>
                  <td className="px-4 py-2 text-[11px]">{booking.market}</td>
                  <td className="tabular px-4 py-2">{booking.subtotal.toLocaleString('ar-EG')}</td>
                  <td className="tabular px-4 py-2">{booking.discountTotal.toLocaleString('ar-EG')}</td>
                  <td className="tabular px-4 py-2">
                    {booking.total.toLocaleString('ar-EG')} {booking.currency}
                  </td>
                  <td className="px-4 py-2">
                    <Badge tone={booking.status === 'confirmed' ? 'approved' : 'neutral'}>
                      {booking.status === 'confirmed' ? 'مؤكد' : 'ملغي'}
                    </Badge>
                  </td>
                  <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {booking.createdAt.replace('T', ' ').slice(0, 16)}
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        aria-label={`كود الكوبون للحجز ${booking.reference}`}
                        placeholder="الكود"
                        className="w-28 rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[12px]"
                        value={codes[booking.id] ?? ''}
                        onChange={(event) =>
                          setCodes((current) => ({ ...current, [booking.id]: event.target.value.toUpperCase() }))
                        }
                        maxLength={40}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy || (codes[booking.id] ?? '').trim() === ''}
                        onClick={() => void redeem(booking.id)}
                      >
                        استخدم
                      </Button>
                      <ArchiveButton
                        path={`/api/accounts/${accountId}/bookings/${booking.id}`}
                        archived={Boolean(booking.archivedAt)}
                      />
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {booking.ticketedAt ? (
                        <span className="text-[11px] text-[color:var(--color-ok)]">
                          صدرت {booking.ticketedAt.replace('T', ' ').slice(0, 16)}
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy || booking.status !== 'confirmed'}
                          onClick={() => void ticket(booking.id)}
                        >
                          أصدر التذكرة
                        </Button>
                      )}
                      {booking.status === 'confirmed' ? (
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void cancel(booking.id)}>
                          إلغاء
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {bookings.length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا توجد حجوزات بعد.</p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

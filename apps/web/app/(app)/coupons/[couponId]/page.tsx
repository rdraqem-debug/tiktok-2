import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { loadBookings, loadCoupon } from '../data';
import { EVENT_LABELS, conditionsLabel, discountLabel } from '../shared';
import { RedeemPanel } from './redeem-panel';

export const dynamic = 'force-dynamic';

export default async function CouponDetailPage({ params }: { params: Promise<{ couponId: string }> }) {
  const { couponId } = await params;
  const payload = await loadCoupon(couponId);
  if (!payload) notFound();
  const { coupon, redemptions, events } = payload;
  const bookings = await loadBookings();
  // A redemption released by a cancellation before ticketing is not a use any
  // more; the log is what says so.
  const released = new Set(
    events.filter((event) => event.type === 'released' && event.redemptionId).map((event) => event.redemptionId),
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h2 className="tabular text-lg font-semibold">{coupon.code}</h2>
          <Badge tone={coupon.status === 'active' ? 'approved' : 'neutral'}>
            {coupon.status === 'active' ? 'نشط' : 'موقوف'}
          </Badge>
          <span className="text-[12px] text-[color:var(--color-muted)]">{coupon.name}</span>
        </div>
        <Link href="/coupons" className="text-[11px] text-[color:var(--color-accent)] hover:underline">
          كل الكوبونات
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { title: 'الخصم', value: discountLabel(coupon) },
          { title: 'مرات الاستخدام', value: coupon.usage.redemptions.toLocaleString('ar-EG') },
          {
            title: 'المتبقي',
            value: coupon.usage.remainingUses === null ? 'بلا حد' : String(coupon.usage.remainingUses),
          },
          { title: 'إجمالي الخصم', value: `${coupon.usage.discountTotal.toLocaleString('ar-EG')} ر.س` },
        ].map((item) => (
          <Card key={item.title}>
            <CardContent>
              <p className="text-[11px] text-[color:var(--color-muted)]">{item.title}</p>
              <p className="tabular mt-1 text-xl font-semibold">{item.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>الشروط</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            أقصى استخدامات {coupon.rules.maxUses === null ? 'بلا حد' : coupon.rules.maxUses} · لكل عميل{' '}
            {coupon.rules.perCustomerLimit === null ? 'بلا حد' : coupon.rules.perCustomerLimit}
          </span>
        </CardHeader>
        <CardContent className="text-[12px] text-[color:var(--color-muted)]">{conditionsLabel(coupon)}</CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>استخدام على حجز</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            الخصم يُحسب ويُكتب في السجل داخل معاملة واحدة
          </span>
        </CardHeader>
        <CardContent>
          <RedeemPanel couponCode={coupon.code} bookings={bookings} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>سجل الاستخدام ({redemptions.length})</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            سجل لا يُعدَّل ولا يُحذف · المستخدم فعليًا {coupon.usage.redemptions}
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[820px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الحجز</th>
                <th className="px-4 py-2 font-medium">العميل</th>
                <th className="px-4 py-2 font-medium">قيمة الحجز</th>
                <th className="px-4 py-2 font-medium">الخصم</th>
                <th className="px-4 py-2 font-medium">الإجمالي بعد الخصم</th>
                <th className="px-4 py-2 font-medium">من استخدمه</th>
                <th className="px-4 py-2 font-medium">الوقت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {redemptions.map((redemption) => (
                <tr key={redemption.id} className={released.has(redemption.id) ? 'opacity-60' : undefined}>
                  <td className="tabular px-4 py-2">
                    {redemption.bookingReference}
                    {released.has(redemption.id) ? (
                      <span className="ms-2 text-[10px] text-[color:var(--color-muted)]">(أُلغي قبل الإصدار)</span>
                    ) : null}
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{redemption.customerRef}</td>
                  <td className="tabular px-4 py-2">
                    {redemption.subtotal.toLocaleString('ar-EG')} {redemption.currency}
                  </td>
                  <td className="tabular px-4 py-2 text-[color:var(--color-ok)]">
                    {redemption.discount.toLocaleString('ar-EG')}
                  </td>
                  <td className="tabular px-4 py-2">{redemption.totalAfter.toLocaleString('ar-EG')}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{redemption.redeemedBy}</td>
                  <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {new Date(redemption.redeemedAt).toLocaleString('ar-EG', {
                      dateStyle: 'short',
                      timeStyle: 'medium',
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {redemptions.length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لم يُستخدم هذا الكوبون بعد.</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>سجل الأحداث ({events.length})</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            الاستخدام والإلغاء والمطابقة، كل واحد بسببه — لا يُعدَّل ولا يُحذف
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الحدث</th>
                <th className="px-4 py-2 font-medium">الحجز</th>
                <th className="px-4 py-2 font-medium">السبب</th>
                <th className="px-4 py-2 font-medium">بواسطة</th>
                <th className="px-4 py-2 font-medium">الوقت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {events.map((event) => (
                <tr key={event.id}>
                  <td className="px-4 py-2">
                    <Badge
                      tone={
                        event.type === 'released' ? 'approved' : event.type === 'kept_spent' ? 'neutral' : 'neutral'
                      }
                    >
                      {EVENT_LABELS[event.type]}
                    </Badge>
                  </td>
                  <td className="tabular px-4 py-2">{event.bookingReference ?? '—'}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]" dir="auto">
                    {event.reason}
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{event.actor}</td>
                  <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {new Date(event.createdAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'medium' })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {events.length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا توجد أحداث بعد.</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { ArchiveButton } from '@/components/archive-button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BookingsPanel } from './bookings-panel';
import { CreateCouponForm } from './create-coupon-form';
import { loadCoupons } from './data';
import { conditionsLabel, discountLabel } from './shared';
import { activeAccount, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function CouponsPage({
  searchParams,
}: {
  searchParams?: Promise<{ includeArchived?: string }>;
}) {
  const account = await activeAccount();
  const params = (await searchParams) ?? {};
  const includeArchived = params.includeArchived === '1';
  const coupons = await loadCoupons(includeArchived);
  const bookings = (await api.bookings(account.id, includeArchived)) ?? [];
  const active = coupons.filter((coupon) => coupon.status === 'active').length;
  const redemptions = coupons.reduce((total, coupon) => total + coupon.usage.redemptions, 0);
  const discount = coupons.reduce((total, coupon) => total + coupon.usage.discountTotal, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { title: 'الكوبونات', value: String(coupons.length) },
          { title: 'النشطة', value: String(active) },
          { title: 'مرات الاستخدام', value: redemptions.toLocaleString('ar-EG') },
          { title: 'إجمالي الخصم', value: `${discount.toLocaleString('ar-EG')} ر.س` },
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
          <CardTitle>كوبون جديد</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            الشروط هنا هي نفسها التي يفحصها الخادم عند الاستخدام
          </span>
        </CardHeader>
        <CardContent>
          <CreateCouponForm />
        </CardContent>
      </Card>

      <BookingsPanel accountId={account.id} bookings={bookings} />

      <Card>
        <CardHeader>
          <CardTitle>الكوبونات ({coupons.length})</CardTitle>
          <span className="flex items-center gap-3 text-[11px] text-[color:var(--color-muted)]">
            الاستخدامات محسوبة من سجل الاستخدام، لا من عدّاد مكتوب
            <Link
              href={includeArchived ? '/coupons' : '/coupons?includeArchived=1'}
              className="text-[color:var(--color-accent)] hover:underline"
            >
              {includeArchived ? 'إخفاء المؤرشف' : 'إظهار المؤرشف'}
            </Link>
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الكود</th>
                <th className="px-4 py-2 font-medium">الاسم</th>
                <th className="px-4 py-2 font-medium">الخصم</th>
                <th className="px-4 py-2 font-medium">الشروط</th>
                <th className="px-4 py-2 font-medium">الاستخدام</th>
                <th className="px-4 py-2 font-medium">المتبقي</th>
                <th className="px-4 py-2 font-medium">إجمالي الخصم</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {coupons.map((coupon) => (
                <tr key={coupon.id}>
                  <td className="tabular px-4 py-2 font-medium">{coupon.code}</td>
                  <td className="px-4 py-2 text-[color:var(--color-muted)]">{coupon.name}</td>
                  <td className="tabular px-4 py-2">{discountLabel(coupon)}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {conditionsLabel(coupon)}
                  </td>
                  <td className="tabular px-4 py-2">
                    {coupon.usage.redemptions.toLocaleString('ar-EG')}
                    {coupon.rules.maxUses !== null ? ` / ${coupon.rules.maxUses.toLocaleString('ar-EG')}` : ''}
                  </td>
                  <td className="tabular px-4 py-2">
                    {coupon.usage.remainingUses === null ? 'بلا حد' : coupon.usage.remainingUses}
                  </td>
                  <td className="tabular px-4 py-2">
                    {coupon.usage.discountTotal.toLocaleString('ar-EG')} ر.س
                  </td>
                  <td className="px-4 py-2">
                    <Badge tone={coupon.status === 'active' ? 'approved' : 'neutral'}>
                      {coupon.status === 'active' ? 'نشط' : 'موقوف'}
                    </Badge>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-3">
                      <Link
                        href={`/coupons/${coupon.id}`}
                        className="text-[11px] text-[color:var(--color-accent)] hover:underline"
                      >
                        الاستخدام والسجل
                      </Link>
                      <ArchiveButton
                        path={`/api/accounts/${account.id}/coupons/${coupon.id}`}
                        archived={Boolean(coupon.archivedAt)}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {coupons.length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا توجد كوبونات على هذا الحساب بعد.</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

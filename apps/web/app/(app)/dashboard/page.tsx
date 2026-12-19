import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

function money(value: number | null): string {
  if (value === null) return '—';
  return value.toLocaleString('ar-EG-u-nu-latn', { maximumFractionDigits: 2 });
}

export default async function DashboardPage() {
  const view = await api.dashboard();
  if (!view) return <p className="text-[12px]">تعذّر تحميل اللوحة.</p>;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">اللوحة</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          كل رقم هنا من قواعد بياناتنا، ولا نداء لمنصة وقت فتح الصفحة. منصة غير مربوطة تغيّر الجملة على البطاقة، ولا تغيّر
          الأرقام. «صفر لأنه مفيش مفتاح» و«صفر لأنه مفيش إنفاق» حالتان مختلفتان، وكل واحدة مكتوبة.
        </p>
      </div>

      <Card>
        <CardHeader><CardTitle>حالة المنصات</CardTitle></CardHeader>
        <CardContent className="grid gap-2 text-[12px] md:grid-cols-2">
          {view.platforms.map((platform) => (
            <div key={platform.platform} className="flex items-center justify-between gap-2 border-b border-[color:var(--color-line)] pb-1 last:border-0">
              <span>{platform.platform}</span>
              <span className="flex items-center gap-2">
                {platform.sentence ? <span className="text-[10px] text-[color:var(--color-muted)]">{platform.sentence}</span> : null}
                <Badge tone={platform.status === 'connected' ? 'approved' : platform.status === 'unconfigured' ? 'neutral' : 'pending'}>
                  {statusLabel(platform.status)}
                </Badge>
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>الأداء</CardTitle></CardHeader>
        <CardContent className="grid gap-2 text-[12px] md:grid-cols-4">
          <p>الإنفاق: {money(view.performance.spend)}</p>
          <p>الظهور: {money(view.performance.impressions)}</p>
          <p>النقرات: {money(view.performance.clicks)}</p>
          <p>CTR: {view.performance.ctr === null ? '—' : `${(view.performance.ctr * 100).toFixed(2)}%`}</p>
          <p>CPC: {money(view.performance.cpc)}</p>
          <p>التحويلات: {money(view.performance.conversions)}</p>
          <p>CPL: {money(view.performance.cpl)}</p>
          <p>CPB: {money(view.performance.cpb)}</p>
          {view.performance.note ? <p className="md:col-span-4 text-[11px] text-[color:var(--color-muted)]">{view.performance.note}</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>الرسائل</CardTitle></CardHeader>
        <CardContent className="text-[12px]">
          {view.messages.byChannel.length === 0 ? (
            <p className="text-[11px] text-[color:var(--color-muted)]">{view.messages.note}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {view.messages.byChannel.slice(0, 10).map((row, index) => (
                <li key={index} className="flex justify-between">
                  <span>{row.channel} · {statusLabel(row.status)}{row.code !== 'none' ? ` · ${row.code}` : ''}</span>
                  <span className="tabular">{row.count}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>الإيراد</CardTitle></CardHeader>
        <CardContent className="grid gap-2 text-[12px] md:grid-cols-4">
          <p>الحجوزات: {view.revenue.bookings}</p>
          <p>الإيراد: {money(view.revenue.revenue)}</p>
          <p>منسوب: {view.revenue.attributed} · غير منسوب: {view.revenue.unattributed}</p>
          <p>تكلفة الحجز: {money(view.revenue.costPerBooking)}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>التتبع</CardTitle></CardHeader>
        <CardContent className="text-[12px]">
          <p>أحداث وصلت: {view.tracking.received} · مطابقة: {view.tracking.matched} · التحويل: {statusLabel(view.tracking.forward)}</p>
          {view.tracking.note ? <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">{view.tracking.note}</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}

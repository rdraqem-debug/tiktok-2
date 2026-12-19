import { NeedsTikTok } from '@/components/provenance-banner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';

export const dynamic = 'force-dynamic';

const METRICS = ['spend', 'impressions', 'clicks', 'conversions'] as const;

const metricLabel: Record<string, string> = {
  spend: 'الإنفاق',
  impressions: 'الظهور',
  clicks: 'النقرات',
  conversions: 'التحويلات',
};

function num(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function fmt(value: number, metric: string): string {
  if (metric === 'spend') return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return Math.round(value).toLocaleString('en-US');
}

export default async function ReportPage() {
  const rows = (await api.report()) ?? [];
  const totals = METRICS.reduce<Record<string, number>>((acc, metric) => {
    acc[metric] = rows.reduce((sum, row) => sum + num((row as unknown as Record<string, unknown>)[metric]), 0);
    return acc;
  }, {});
  const spend = totals.spend ?? 0;
  const clicks = totals.clicks ?? 0;
  const impressions = totals.impressions ?? 0;
  const conversions = totals.conversions ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <NeedsTikTok what="التقرير اليومي من بيانات إعلانية حقيقية" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-[11px] text-[color:var(--color-muted)]">إجمالي الإنفاق (30 يوم)</p>
            <p className="tabular mt-1 text-xl font-semibold">{fmt(spend, 'spend')} ر.س</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-[11px] text-[color:var(--color-muted)]">نسبة النقر</p>
            <p className="tabular mt-1 text-xl font-semibold">
              {impressions > 0 ? ((clicks / impressions) * 100).toFixed(2) : '0.00'}%
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-[11px] text-[color:var(--color-muted)]">تكلفة التحويل</p>
            <p className="tabular mt-1 text-xl font-semibold">{conversions > 0 ? (spend / conversions).toFixed(2) : '—'}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-[11px] text-[color:var(--color-muted)]">عدد الأيام</p>
            <p className="tabular mt-1 text-xl font-semibold">{rows.length}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>التقرير اليومي</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">من جدول القياس الذي يكتبه المزامن، آخر 30 يوم</span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">اليوم</th>
                {METRICS.map((metric) => (
                  <th key={metric} className="px-4 py-2 font-medium">{metricLabel[metric]}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {rows.map((row) => {
                const record = row as unknown as Record<string, unknown>;
                return (
                  <tr key={String(record.day)}>
                    <td className="tabular px-4 py-2">{String(record.day)}</td>
                    {METRICS.map((metric) => (
                      <td key={metric} className="tabular px-4 py-2">{fmt(num(record[metric]), metric)}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 ? <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا توجد قياسات في هذه الفترة.</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}

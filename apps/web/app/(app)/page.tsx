import { NeedsTikTok } from '@/components/provenance-banner';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { MetricChart } from '@/components/metric-chart';
import { RealDataBlock } from '@/components/real-data';
import { readCrmContacts } from './crm/contacts';
import { api } from '@/lib/api';

export const dynamic = 'force-dynamic';

function money(value: number, currency = 'SAR'): string {
  return `${value.toLocaleString('en-US', { maximumFractionDigits: 0 })} ${currency === 'SAR' ? 'ر.س' : currency}`;
}

export default async function OverviewPage() {
  const [overview, approvals, crm] = await Promise.all([api.overview(), api.changeRequests(), readCrmContacts()]);
  const currency = overview?.wallet?.currency ?? 'SAR';
  const pending = (approvals ?? []).filter((request) => request.status === 'pending');

  if (!overview) {
    return (
      <div className="flex flex-col gap-4">
        <RealDataBlock crm={crm} />
        <Card>
          <CardContent>
            <p className="text-[13px] text-[color:var(--color-muted)]">
              تعذّر قراءة بيانات الإعلانات. تأكد أن الـAPI يعمل وأن الجلسة صالحة.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <RealDataBlock crm={crm} />
      <NeedsTikTok what="أرقام الإنفاق والتحليلات اليومية من حسابك الإعلاني" />
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { title: 'الرصيد', value: money(Number(overview.wallet?.balance ?? 0), currency), hint: 'محفظة داخلية — ليست رصيد إعلاني مجاني' },
          { title: 'إنفاق 7 أيام', value: money(overview.spend7d, currency), hint: `متوسط يومي ${money(overview.dailyAverage, currency)}` },
          { title: 'إنفاق 30 يوم', value: money(overview.spend30d, currency), hint: `${overview.campaigns.active} من ${overview.campaigns.total} حملة نشطة` },
          { title: 'بانتظار الموافقة', value: String(overview.pendingApprovals), hint: 'لا يُنفَّذ أي طلب قبل موافقة إنسان' },
        ].map((kpi) => (
          <Card key={kpi.title}>
            <CardContent>
              <p className="text-[11px] text-[color:var(--color-muted)]">{kpi.title}</p>
              <p className="tabular mt-1 text-2xl font-semibold">{kpi.value}</p>
              <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">{kpi.hint}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>الإنفاق اليومي — 30 يوم</CardTitle>
            <span className="text-[11px] text-[color:var(--color-muted)]">من جدول القياس نفسه</span>
          </CardHeader>
          <CardContent>
            <MetricChart
              title="الإنفاق اليومي"
              points={overview.series.map((point) => ({ label: point.day.slice(5), value: point.spend }))}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>تنبيهات مفتوحة</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {overview.alerts.length === 0 ? (
              <p className="text-[12px] text-[color:var(--color-muted)]">لا توجد تنبيهات.</p>
            ) : (
              overview.alerts.map((alert) => (
                <div key={alert.id} className="rounded-[10px] border border-[color:var(--color-line)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium">{alert.title}</span>
                    <Badge tone={alert.severity === 'critical' ? 'rejected' : alert.severity === 'warning' ? 'pending' : 'neutral'}>
                      {alert.severity === 'critical' ? 'حرج' : alert.severity === 'warning' ? 'تحذير' : 'معلومة'}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">{alert.body}</p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>طلبات بانتظارك</CardTitle>
          <a href="/approvals" className="text-[11px] text-[color:var(--color-accent)]">
            كل الطلبات
          </a>
        </CardHeader>
        <CardContent>
          {pending.length === 0 ? (
            <p className="text-[12px] text-[color:var(--color-muted)]">لا يوجد شيء بانتظار الموافقة.</p>
          ) : (
            <ul className="divide-y divide-[color:var(--color-line)]">
              {pending.map((request) => (
                <li key={request.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[12px]">{request.reason}</p>
                    <p className="text-[11px] text-[color:var(--color-muted)]">
                      {request.action} · {request.requestedBy}
                    </p>
                  </div>
                  <Badge tone="pending">بانتظار الموافقة</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

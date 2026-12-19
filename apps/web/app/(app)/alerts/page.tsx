import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ActionButton } from '@/components/actions';
import { activeAccount, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

const severityTone: Record<string, 'approved' | 'pending' | 'rejected'> = {
  critical: 'rejected',
  warning: 'pending',
  info: 'approved',
};

const severityLabel: Record<string, string> = {
  critical: 'حرج',
  warning: 'تحذير',
  info: 'معلومة',
};

const kindLabel: Record<string, string> = {
  low_balance: 'الرصيد منخفض',
  spend_anomaly: 'شذوذ في الإنفاق',
  sync: 'آخر مزامنة',
  rule: 'قاعدة',
};

export default async function AlertsPage() {
  const account = await activeAccount();
  const alerts = (await api.alerts()) ?? [];
  const open = alerts.filter((alert) => !alert.acknowledged);

  return (
    <Card>
      <CardHeader>
        <CardTitle>التنبيهات المفتوحة ({open.length})</CardTitle>
        <span className="text-[11px] text-[color:var(--color-muted)]">كل تنبيه مربوط بالحساب والقياس الذي أنتجه</span>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full min-w-[760px] text-right text-[12px]">
          <thead className="text-[11px] text-[color:var(--color-muted)]">
            <tr className="border-b border-[color:var(--color-line)]">
              <th className="px-4 py-2 font-medium">الخطورة</th>
              <th className="px-4 py-2 font-medium">النوع</th>
              <th className="px-4 py-2 font-medium">العنوان</th>
              <th className="px-4 py-2 font-medium">التفصيل</th>
              <th className="px-4 py-2 font-medium">وقت الإنشاء</th>
              <th className="px-4 py-2 font-medium">إجراء</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[color:var(--color-line)]">
            {open.map((alert) => (
              <tr key={alert.id}>
                <td className="px-4 py-2">
                  <Badge tone={severityTone[alert.severity] ?? 'pending'}>
                    {severityLabel[alert.severity] ?? alert.severity}
                  </Badge>
                </td>
                <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{kindLabel[alert.kind] ?? 'غير معروف'}</td>
                <td className="px-4 py-2">{alert.title}</td>
                <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{alert.body}</td>
                <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                  {new Date(alert.createdAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })}
                </td>
                <td className="px-4 py-2">
                  <ActionButton
                    label="تأكيد الاطلاع"
                    path={`/accounts/${account.id}/alerts/${alert.id}/acknowledge`}
                    body={{}}
                    variant="outline"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {open.length === 0 ? <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا توجد تنبيهات مفتوحة الآن.</p> : null}
      </CardContent>
    </Card>
  );
}

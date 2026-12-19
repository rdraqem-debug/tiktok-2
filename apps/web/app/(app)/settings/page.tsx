import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { GrantForm, RevokeGrant } from '@/components/grant-form';
import { activeAccount, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const account = await activeAccount();
  const [grants, rules] = await Promise.all([api.grants(), api.rules()]);

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>الصلاحيات — أربع أبعاد</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">مستخدم × حساب × إجراء × عميل</span>
        </CardHeader>
        <CardContent className="border-b border-[color:var(--color-line)] pb-3">
          <GrantForm accountId={account.id} />
          <p className="mt-2 text-[11px] text-[color:var(--color-muted)]">
            كل صلاحية صف في الجدول: تُضاف وتُلغى من هنا، وكلاهما يُسجَّل في سجل التدقيق باسم المنفّذ.
          </p>
        </CardContent>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[700px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">المستخدم</th>
                <th className="px-4 py-2 font-medium">الحساب</th>
                <th className="px-4 py-2 font-medium">الإجراء</th>
                <th className="px-4 py-2 font-medium">العميل</th>
                <th className="px-4 py-2 font-medium">الأثر</th>
                <th className="px-4 py-2 font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {(grants ?? []).map((grant) => (
                <tr key={grant.id}>
                  <td className="px-4 py-2 text-[11px]">{grant.subject}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{grant.adAccount}</td>
                  <td className="px-4 py-2">{grant.action}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{grant.client}</td>
                  <td className="px-4 py-2">
                    <Badge tone={grant.effect === 'allow' ? 'approved' : 'rejected'}>
                      {grant.effect === 'allow' ? 'سماح' : 'منع'}
                    </Badge>
                  </td>
                  <td className="px-4 py-2">
                    <RevokeGrant accountId={grant.adAccount} grantId={grant.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>القواعد ({rules?.length ?? 0})</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">القاعدة تقترح طلب تغيير، ولا تنفّذ شيئًا</span>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-[color:var(--color-line)]">
            {(rules ?? []).map((rule) => (
              <li key={rule.id} className="flex items-start justify-between gap-3 py-2">
                <div>
                  <p className="text-[12px] font-medium">
                    {rule.name} <span className="text-[11px] text-[color:var(--color-muted)]">v{rule.version}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">{rule.description}</p>
                  <pre className="mt-1 overflow-x-auto rounded-[8px] bg-[color:var(--color-surface-2)] p-2 text-[10px] text-[color:var(--color-muted)]">
                    {JSON.stringify(rule.condition)}
                  </pre>
                </div>
                <Badge tone={rule.enabled ? 'approved' : 'neutral'}>{rule.enabled ? 'مفعّلة' : 'موقوفة'}</Badge>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EditRule, RuleForm } from '@/components/policy-rule-form';
import { activeAccount, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

const severityTone: Record<string, 'approved' | 'pending' | 'rejected'> = {
  block: 'rejected',
  warn: 'pending',
};

const severityLabel: Record<string, string> = {
  block: 'مانع',
  warn: 'تحذير',
};

const categoryLabel: Record<string, string> = {
  health: 'صحة',
  claims: 'ادعاءات',
  pricing: 'أسعار',
  pressure: 'ضغط',
  contact: 'تواصل',
  comparison: 'مقارنة',
};

export default async function PolicyPage() {
  const account = await activeAccount();
  const [rules, issues] = await Promise.all([api.policyRules(), api.policyIssues()]);
  const blocked = (issues ?? []).filter((issue) => issue.severity === 'block');

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Card>
          <CardContent>
            <p className="text-[11px] text-[color:var(--color-muted)]">قواعد نشطة</p>
            <p className="tabular mt-1 text-xl font-semibold">{(rules ?? []).filter((rule) => rule.active).length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-[11px] text-[color:var(--color-muted)]">مخالفات مانعة</p>
            <p className="tabular mt-1 text-xl font-semibold">{blocked.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-[11px] text-[color:var(--color-muted)]">كل الملاحظات</p>
            <p className="tabular mt-1 text-xl font-semibold">{(issues ?? []).length}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>جدول السياسات ({(rules ?? []).length})</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            القواعد بيانات لا كود: تُقرأ من الجدول وتُطابق على نص كل إبداع
          </span>
        </CardHeader>
        <CardContent className="border-b border-[color:var(--color-line)] pb-3">
          <RuleForm accountId={account.id} />
          <p className="mt-2 text-[11px] text-[color:var(--color-muted)]">
            كل إضافة أو تعديل يُسجَّل في سجل التدقيق باسم المستخدم، وأثره يظهر في الفحص التالي للإبداعات.
          </p>
        </CardContent>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[820px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الخطورة</th>
                <th className="px-4 py-2 font-medium">التصنيف</th>
                <th className="px-4 py-2 font-medium">القاعدة</th>
                <th className="px-4 py-2 font-medium">الوصف</th>
                <th className="px-4 py-2 font-medium">النمط</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {(rules ?? []).map((rule) => (
                <tr key={rule.code}>
                  <td className="px-4 py-2">
                    <Badge tone={severityTone[rule.severity] ?? 'pending'}>{severityLabel[rule.severity] ?? rule.severity}</Badge>
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {categoryLabel[rule.category] ?? rule.category}
                  </td>
                  <td className="px-4 py-2">{rule.titleAr}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{rule.descriptionAr}</td>
                  <td className="px-4 py-2 text-[10px] text-[color:var(--color-muted)]" dir="ltr">
                    {rule.pattern}
                  </td>
                  <td className="px-4 py-2">
                    <Badge tone={rule.active ? 'approved' : 'pending'}>{rule.active ? 'نشطة' : 'موقوفة'}</Badge>
                  </td>
                  <td className="px-4 py-2">
                    <EditRule
                      accountId={account.id}
                      rule={{
                        code: rule.code,
                        category: rule.category,
                        severity: rule.severity,
                        titleAr: rule.titleAr,
                        descriptionAr: rule.descriptionAr,
                        pattern: rule.pattern,
                        active: rule.active,
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>ملاحظات آخر فحص ({(issues ?? []).length})</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">ما وجده الفحص على الإبداعات، من جدول الفحوص نفسه</span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الإبداع</th>
                <th className="px-4 py-2 font-medium">القاعدة</th>
                <th className="px-4 py-2 font-medium">الخطورة</th>
                <th className="px-4 py-2 font-medium">النص المطابق</th>
                <th className="px-4 py-2 font-medium">وقت الفحص</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {(issues ?? []).map((issue) => (
                <tr key={`${issue.adId}-${issue.ruleCode}`}>
                  <td className="px-4 py-2">{issue.adName}</td>
                  <td className="px-4 py-2 text-[11px]">{issue.title}</td>
                  <td className="px-4 py-2">
                    <Badge tone={severityTone[issue.severity] ?? 'pending'}>{severityLabel[issue.severity] ?? issue.severity}</Badge>
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{issue.matchedText ?? '—'}</td>
                  <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {new Date(issue.checkedAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(issues ?? []).length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لم يسجل أي إبداع ملاحظة بعد. شغّل الفحص من مكتبة الإبداعات.</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

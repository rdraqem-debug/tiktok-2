import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';

export const dynamic = 'force-dynamic';

/**
 * The score is a sum of named events. Each rule is a row with its points, so the
 * operator can see exactly what counts and change it, and the events screen (on
 * the contact) shows what did not count and why.
 */
export default async function ScoringSettingsPage() {
  const rules = (await api.scoreRules()) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">درجة الاهتمام</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          الدرجة مجموع أحداث مسماة، كل حدث صف واحد، ومفتاحه جهة الاتصال + القاعدة + المصدر، فحدث يصل مرتين يُحتسب مرة.
          ما لا يُحتسب يُحفظ بسببه: قاعدة موقوفة، أو قاعدة غير معروفة، أو مكرر.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>القواعد ({rules.length})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">القاعدة</th>
                <th className="px-4 py-2 font-medium">النقاط</th>
                <th className="px-4 py-2 font-medium">النافذة</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.code} className="border-b border-[color:var(--color-line)] last:border-0">
                  <td className="px-4 py-2">
                    {rule.label}
                    <div className="text-[10px] text-[color:var(--color-muted)]">{rule.code}</div>
                  </td>
                  <td className="px-4 py-2">{rule.points}</td>
                  <td className="px-4 py-2 text-[11px]">{rule.windowDays} يومًا</td>
                  <td className="px-4 py-2">
                    {rule.active ? <Badge tone="approved">تعمل</Badge> : <Badge tone="neutral">موقوفة</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

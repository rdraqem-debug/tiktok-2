import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ExportCreate } from '@/components/export-create';
import { api, activeAccount } from '@/lib/api';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, { label: string; tone: 'approved' | 'pending' | 'neutral' | 'rejected' }> = {
  draft: { label: 'مسودة', tone: 'neutral' },
  ready: { label: 'جاهز', tone: 'pending' },
  sent: { label: 'مرفوع', tone: 'approved' },
  failed: { label: 'فشل', tone: 'rejected' },
  expired: { label: 'قديم', tone: 'rejected' },
};

export default async function ExportsPage() {
  const account = await activeAccount();
  const exports = (await api.audienceExports()) ?? [];
  const segments = (await api.segments()) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">تصدير الجماهير</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          إعادة الاستهداف تصدير شريحة، والموافقة تُفرض عند الخروج: كل عضو يُحسب، ومعاه سبب لو اتستبعد. ما يخرج للمنصة
          بصمة فقط، لا رقم ولا بريد.
        </p>
      </div>
      <Card>
        <CardHeader><CardTitle>تصدير جديد</CardTitle></CardHeader>
        <CardContent>
          <ExportCreate
            account={account.id}
            segments={segments.map((segment) => ({ id: segment.id, name: segment.name }))}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>التصديرات ({exports.length})</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {exports.length === 0 ? (
            <p className="px-4 py-3 text-[12px] text-[color:var(--color-muted)]">لا تصديرات بعد.</p>
          ) : (
            <table className="w-full min-w-[820px] text-right text-[12px]">
              <thead className="text-[11px] text-[color:var(--color-muted)]">
                <tr className="border-b border-[color:var(--color-line)]">
                  <th className="px-4 py-2 font-medium">الشريحة</th>
                  <th className="px-4 py-2 font-medium">المنصة</th>
                  <th className="px-4 py-2 font-medium">الأعضاء</th>
                  <th className="px-4 py-2 font-medium">مضمون</th>
                  <th className="px-4 py-2 font-medium">مستبعد</th>
                  <th className="px-4 py-2 font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {exports.map((row) => (
                  <tr key={row.id} className="border-b border-[color:var(--color-line)] last:border-0">
                    <td className="px-4 py-2">
                      <a href={`/audiences/exports/${row.id}`} className="underline-offset-2 hover:underline">
                        {row.segmentName ?? row.segmentId}
                      </a>
                    </td>
                    <td className="px-4 py-2">{row.platform}</td>
                    <td className="px-4 py-2">{row.memberCount}</td>
                    <td className="px-4 py-2">{row.includedCount}</td>
                    <td className="px-4 py-2 text-[11px]">
                      بلا موافقة {row.excludedNoConsent} · بلا معرّف {row.excludedNoIdentifier}
                    </td>
                    <td className="px-4 py-2">
                      <Badge tone={STATUS[row.status]?.tone ?? 'neutral'}>{STATUS[row.status]?.label ?? "حالة غير معروفة"}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

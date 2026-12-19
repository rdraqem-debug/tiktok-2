import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function AuditPage() {
  const rows = (await api.audit()) ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>سجل التغييرات ({rows.length})</CardTitle>
        <span className="text-[11px] text-[color:var(--color-muted)]">
          سجل إضافي فقط: كل صف يحمل القيمة قبل وبعد
        </span>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full min-w-[820px] text-right text-[12px]">
          <thead className="text-[11px] text-[color:var(--color-muted)]">
            <tr className="border-b border-[color:var(--color-line)]">
              <th className="px-4 py-2 font-medium">الوقت</th>
              <th className="px-4 py-2 font-medium">الفاعل</th>
              <th className="px-4 py-2 font-medium">الإجراء</th>
              <th className="px-4 py-2 font-medium">الكيان</th>
              <th className="px-4 py-2 font-medium">قبل</th>
              <th className="px-4 py-2 font-medium">بعد</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[color:var(--color-line)]">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                  {new Date(row.at).toISOString().replace('T', ' ').slice(0, 16)}
                </td>
                <td className="px-4 py-2 text-[11px]">{row.actorId}</td>
                <td className="px-4 py-2">{row.action}</td>
                <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                  {row.entityType}:{row.entityId}
                </td>
                <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                  {row.before ? JSON.stringify(row.before) : '—'}
                </td>
                <td className="tabular px-4 py-2 text-[11px]">{row.after ? JSON.stringify(row.after) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ExportActions } from '@/components/export-actions';
import { api, activeAccount } from '@/lib/api';

export const dynamic = 'force-dynamic';

const EXPORT_STATUS_LABEL: Record<string, string> = {
  draft: 'مسودة',
  ready: 'جاهز',
  sent: 'مرفوع',
  failed: 'فشل',
  expired: 'قديم',
};

export default async function ExportDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const account = await activeAccount();
  const { id } = await params;
  const row = await api.audienceExport(id);
  if (!row) return <p className="text-[12px]">التصدير غير موجود.</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-base font-semibold">{row.segmentName ?? row.segmentId}</h1>
        <Badge tone={row.status === 'sent' ? 'approved' : row.status === 'failed' ? 'rejected' : 'pending'}>{EXPORT_STATUS_LABEL[row.status] ?? 'حالة غير معروفة'}</Badge>
        <span className="text-[11px] text-[color:var(--color-muted)]">المنصة: {row.platform}</span>
        <a href="/audiences/exports" className="ms-auto text-[11px] text-[color:var(--color-muted)]">رجوع</a>
      </div>

      {row.staleSentence ? (
        <div className="rounded-[8px] border border-[color:var(--color-danger)] px-3 py-2 text-[12px] text-[color:var(--color-danger)]">
          {row.staleSentence}
        </div>
      ) : null}
      {row.refusalReason ? (
        <div className="rounded-[8px] border border-[color:var(--color-line)] px-3 py-2 text-[12px]">{row.refusalReason}</div>
      ) : null}

      <Card>
        <CardHeader><CardTitle>الأرقام</CardTitle></CardHeader>
        <CardContent className="grid gap-2 text-[12px] md:grid-cols-3">
          <p>الأعضاء: {row.memberCount}</p>
          <p>مضمون: {row.includedCount}</p>
          <p>بلا موافقة: {row.excludedNoConsent} · بلا معرّف: {row.excludedNoIdentifier}</p>
          <p className="md:col-span-3 text-[10px] text-[color:var(--color-muted)]">
            بصمة المحتوى: {row.payloadSha256 ? row.payloadSha256.slice(0, 24) : '—'} — تُحسب قبل الإرسال، فما سيُرسل يمكن إثباته.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>الإجراء</CardTitle></CardHeader>
        <CardContent>
          <ExportActions account={account.id} exportId={row.id} status={row.status} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>الأعضاء ({row.members.length})</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[720px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">جهة الاتصال</th>
                <th className="px-4 py-2 font-medium">مضمون</th>
                <th className="px-4 py-2 font-medium">السبب</th>
                <th className="px-4 py-2 font-medium">البصمة</th>
              </tr>
            </thead>
            <tbody>
              {row.members.map((member) => (
                <tr key={member.contactKey} className="border-b border-[color:var(--color-line)] last:border-0">
                  <td className="px-4 py-2 text-[11px]">{member.contactKey}</td>
                  <td className="px-4 py-2">{member.included ? 'نعم' : 'لا'}</td>
                  <td className="px-4 py-2 text-[11px]">{member.reason ?? '—'}</td>
                  <td className="px-4 py-2 text-[10px] text-[color:var(--color-muted)]">{member.hashedIdentifier ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

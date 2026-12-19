import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

export default async function ConnectionDetailPage({ params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  const connection = await api.connection(platform);
  if (!connection) return <p className="text-[12px]">الاتصال غير موجود.</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <h1 className="text-base font-semibold">{platform}</h1>
        <Badge tone={connection.status === 'connected' ? 'approved' : connection.status === 'unconfigured' ? 'neutral' : 'pending'}>
          {statusLabel(connection.status)}
        </Badge>
        <a href="/connections" className="ms-auto text-[11px] text-[color:var(--color-muted)]">رجوع</a>
      </div>
      <Card>
        <CardHeader><CardTitle>الحالة</CardTitle></CardHeader>
        <CardContent className="grid gap-2 text-[12px] md:grid-cols-2">
          <p>قراءة: {connection.capabilityRead ? 'نعم' : 'لا'} · كتابة: {connection.capabilityWrite ? 'نعم' : 'لا'}</p>
          <p className="text-[11px] text-[color:var(--color-muted)]">
            آخر تحقق: {connection.lastVerifiedAt ? new Date(connection.lastVerifiedAt).toLocaleString('ar') : 'لم يُفحص بعد'}
          </p>
          <p className="text-[11px]">مسار الخزنة: {connection.vaultPath ?? '—'}</p>
          <p className="text-[11px]">بصمة المشفّر: {connection.ciphertextHash ? `${connection.ciphertextHash.slice(0, 16)}…` : '—'}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>آخر عشرة فحوص</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {connection.checks.length === 0 ? (
            <p className="px-4 py-3 text-[12px] text-[color:var(--color-muted)]">لا فحوص بعد: الحالة لا تُثبت إلا بفحص.</p>
          ) : (
            <table className="w-full min-w-[640px] text-right text-[12px]">
              <thead className="text-[11px] text-[color:var(--color-muted)]">
                <tr className="border-b border-[color:var(--color-line)]">
                  <th className="px-4 py-2 font-medium">الوقت</th>
                  <th className="px-4 py-2 font-medium">الفحص</th>
                  <th className="px-4 py-2 font-medium">HTTP</th>
                  <th className="px-4 py-2 font-medium">النتيجة</th>
                </tr>
              </thead>
              <tbody>
                {connection.checks.map((check, index) => (
                  <tr key={index} className="border-b border-[color:var(--color-line)] last:border-0">
                    <td className="px-4 py-2 text-[11px]">{new Date(check.at).toLocaleString('ar')}</td>
                    <td className="px-4 py-2 text-[11px]">{check.probe}</td>
                    <td className="px-4 py-2 text-[11px]">{check.httpStatus ?? '—'}</td>
                    <td className="px-4 py-2 text-[11px]">
                      {check.ok ? 'نجح' : (check.code ?? 'فشل')} {check.message ? `— ${check.message}` : ''}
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

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function PagesPage() {
  const pages = (await api.landingPages()) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">الصفحات</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          صفحة تُبنى من بلوكات محددة، لا HTML حر: تبقى عربية سليمة وسريعة ولا يمكن أن يدخلها سكربت. النموذج داخلها هو نفسه
          الذي يُرسل إلى /f/&lt;key&gt;/submit.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <a href="/forms" className="rounded-[6px] border border-[color:var(--color-line)] px-2 py-1 text-[11px]">النماذج</a>
        <span className="text-[11px] text-[color:var(--color-muted)]">الصفحات: {pages.length}</span>
      </div>
      <Card>
        <CardHeader><CardTitle>القائمة ({pages.length})</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {pages.length === 0 ? (
            <p className="px-4 py-3 text-[12px] text-[color:var(--color-muted)]">لا صفحات بعد. أول صفحة تُبنى بعد أن يصبح للنموذج نص موافقة معتمد.</p>
          ) : (
            <table className="w-full min-w-[720px] text-right text-[12px]">
              <thead className="text-[11px] text-[color:var(--color-muted)]">
                <tr className="border-b border-[color:var(--color-line)]">
                  <th className="px-4 py-2 font-medium">العنوان</th>
                  <th className="px-4 py-2 font-medium">الرابط</th>
                  <th className="px-4 py-2 font-medium">النموذج</th>
                  <th className="px-4 py-2 font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {pages.map((page) => (
                  <tr key={page.id} className="border-b border-[color:var(--color-line)] last:border-0">
                    <td className="px-4 py-2">{page.title}</td>
                    <td className="px-4 py-2 text-[11px]"><a href={`/p/${page.slug}`} className="underline-offset-2 hover:underline">/p/{page.slug}</a></td>
                    <td className="px-4 py-2 text-[11px]">{page.formName ?? '—'}</td>
                    <td className="px-4 py-2">{page.status === 'live' ? <Badge tone="approved">منشورة</Badge> : <Badge tone="neutral">مسودة</Badge>}</td>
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

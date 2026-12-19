import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { loadImports } from './data';
import { ImportClient } from './import-client';

export const dynamic = 'force-dynamic';

export default async function ImportPage() {
  const batches = await loadImports();
  const imported = batches.reduce((total, batch) => total + batch.rowsImported, 0);
  const rejected = batches.reduce((total, batch) => total + batch.rowsRejected, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { title: 'ملفات مستوردة', value: String(batches.length) },
          { title: 'صفوف دخلت', value: imported.toLocaleString('ar-EG') },
          { title: 'صفوف مرفوضة', value: rejected.toLocaleString('ar-EG') },
          {
            title: 'آخر استيراد',
            value: batches[0]
              ? new Date(batches[0].createdAt).toLocaleString('ar-EG', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })
              : '—',
          },
        ].map((item) => (
          <Card key={item.title}>
            <CardContent>
              <p className="text-[11px] text-[color:var(--color-muted)]">{item.title}</p>
              <p className="tabular mt-1 text-xl font-semibold">{item.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>استيراد تصدير TikTok</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            يُقرأ الشكل من سطر العناوين، ويُكتب في نفس جداول الحملات والمقاييس التي تقرأها الصفحات
          </span>
        </CardHeader>
        <CardContent>
          <ImportClient />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>سجل الاستيراد ({batches.length})</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            كل ملف بدفعة، بعدد الصفوف المقبولة والمرفوضة وأسباب الرفض، والمستوى الذي كُتب عليه
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[860px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الملف</th>
                <th className="px-4 py-2 font-medium">الصفوف</th>
                <th className="px-4 py-2 font-medium">دخلت</th>
                <th className="px-4 py-2 font-medium">مرفوضة</th>
                <th className="px-4 py-2 font-medium">حملات</th>
                <th className="px-4 py-2 font-medium">المستوى</th>
                <th className="px-4 py-2 font-medium">العملة</th>
                <th className="px-4 py-2 font-medium">بواسطة</th>
                <th className="px-4 py-2 font-medium">الوقت</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {batches.map((batch) => (
                <tr key={batch.id}>
                  <td className="px-4 py-2">
                    <div className="font-medium">{batch.filename}</div>
                    {batch.rejected.length > 0 ? (
                      <ul className="mt-1 flex flex-col gap-0.5 text-[10px] text-[color:var(--color-danger)]">
                        {batch.rejected.slice(0, 3).map((row) => (
                          <li key={row.line}>
                            سطر {row.line}: {row.reason}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </td>
                  <td className="tabular px-4 py-2">{batch.rowsTotal}</td>
                  <td className="tabular px-4 py-2 text-[color:var(--color-ok)]">{batch.rowsImported}</td>
                  <td className="tabular px-4 py-2">
                    {batch.rowsRejected > 0 ? (
                      <span className="text-[color:var(--color-danger)]">{batch.rowsRejected}</span>
                    ) : (
                      0
                    )}
                  </td>
                  <td className="tabular px-4 py-2">{batch.campaignsTouched}</td>
                  <td className="px-4 py-2 text-[11px]">
                    {batch.grain === 'ad_group' ? (
                      <span>
                        مجموعة إعلانية
                        {batch.adGroupsTouched > 0 ? (
                          <span className="text-[color:var(--color-muted)]">
                            {' '}
                            ({batch.adGroupsTouched} مجموعة جديدة)
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-[color:var(--color-muted)]">حملة</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {batch.currency ?? '—'}
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{batch.createdBy}</td>
                  <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {new Date(batch.createdAt).toLocaleString('ar-EG', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </td>
                  <td className="px-4 py-2">
                    <Badge tone={batch.status === 'applied' ? 'approved' : 'rejected'}>
                      {batch.status === 'applied' ? 'تم' : 'فشل'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {batches.length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">
              لا استيرادات بعد. ارفع تصديرًا من Ads Manager ليظهر هنا.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

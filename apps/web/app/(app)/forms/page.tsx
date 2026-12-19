import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function FormsPage() {
  const forms = (await api.forms()) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">النماذج</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          نموذج عام محمي بستة أشياء لا تحتاج مفتاحًا منك: مفتاح عام لا يصرّح بشيء، قائمة أصول مسموحة، حدّ معدّل يعيش بعد
          إعادة التشغيل، حقل مصيدة، حدّ أدنى لزمن التعبئة، ومعرّف إرسال يمنع التكرار. كل رفض يُكتب صفًا بسببه.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <a href="/forms/new" className="rounded-[6px] bg-[color:var(--color-accent)] px-2 py-1 text-[11px] text-[color:var(--color-accent-ink)]">
          نموذج جديد
        </a>
        <a href="/pages" className="rounded-[6px] border border-[color:var(--color-line)] px-2 py-1 text-[11px]">الصفحات</a>
        <span className="text-[11px] text-[color:var(--color-muted)]">النماذج: {forms.length}</span>
      </div>
      {forms.length === 0 ? (
        <Card>
          <CardHeader><CardTitle>لا نماذج بعد</CardTitle></CardHeader>
          <CardContent className="text-[12px]">ابدأ بنموذج: الاسم والجوال مطلوبان، والبريد اختياري، ونص الموافقة يُحفظ كما هو.</CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader><CardTitle>القائمة ({forms.length})</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full min-w-[820px] text-right text-[12px]">
              <thead className="text-[11px] text-[color:var(--color-muted)]">
                <tr className="border-b border-[color:var(--color-line)]">
                  <th className="px-4 py-2 font-medium">النموذج</th>
                  <th className="px-4 py-2 font-medium">الإرسال</th>
                  <th className="px-4 py-2 font-medium">موافق</th>
                  <th className="px-4 py-2 font-medium">مرفوض</th>
                  <th className="px-4 py-2 font-medium">الحالة</th>
                  <th className="px-4 py-2 font-medium">الرابط</th>
                </tr>
              </thead>
              <tbody>
                {forms.map((form) => (
                  <tr key={form.id} className="border-b border-[color:var(--color-line)] last:border-0">
                    <td className="px-4 py-2">
                      <a href={`/forms/${form.id}`} className="font-medium underline-offset-2 hover:underline">{form.name}</a>
                    </td>
                    <td className="px-4 py-2">{form.total ?? 0}</td>
                    <td className="px-4 py-2">{form.consented ?? 0}</td>
                    <td className="px-4 py-2">{form.rejected ?? 0}</td>
                    <td className="px-4 py-2">
                      {form.status === 'live' ? <Badge tone="approved">مباشر</Badge> : form.status === 'paused' ? <Badge tone="pending">موقوف</Badge> : <Badge tone="neutral">مسودة</Badge>}
                    </td>
                    <td className="px-4 py-2 text-[10px] text-[color:var(--color-muted)]">/f/{form.publicKey.slice(0, 8)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

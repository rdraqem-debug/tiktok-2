import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';

export const dynamic = 'force-dynamic';

/**
 * Segments are materialised: a definition, and a member list stamped with when
 * it was computed. The list says which ones moved since, because a campaign
 * pinned to a moved definition refuses to send and the operator should see it
 * here rather than at send time.
 */
export default async function SegmentsPage() {
  const segments = (await api.segments()) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">الشرائح</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          شريحة = تعريف محفوظ + قائمة أعضاء محسوبة بتاريخ. الإرسال يقرأ الأعضاء، ولا يشغّل التعريف وقت الإرسال، فما
          اعتُمد هو ما يُرسل. تعريف يتغيّر بعد الاعتماد يجعل الحملة ترفض بـ segment_stale بدل أن ترسل إلى قائمة أخرى.
        </p>
      </div>

      <div className="flex items-center gap-2">
        <a
          href="/segments/new"
          className="rounded-[6px] bg-[color:var(--color-accent)] px-2 py-1 text-[11px] text-[color:var(--color-accent-ink)]"
        >
          شريحة جديدة
        </a>
        <span className="text-[11px] text-[color:var(--color-muted)]">الشرائح: {segments.length}</span>
      </div>

      {segments.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>لا شرائح بعد</CardTitle>
          </CardHeader>
          <CardContent className="text-[12px]">
            <p>الشريحة تُبنى من حقول نعرفها فعلًا: حجوزات مؤكدة، السوق، درجة الاهتمام، موافقة البريد، القناة المتاحة.</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>القائمة ({segments.length})</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full min-w-[820px] text-right text-[12px]">
              <thead className="text-[11px] text-[color:var(--color-muted)]">
                <tr className="border-b border-[color:var(--color-line)]">
                  <th className="px-4 py-2 font-medium">الشريحة</th>
                  <th className="px-4 py-2 font-medium">الأعضاء</th>
                  <th className="px-4 py-2 font-medium">آخر حساب</th>
                  <th className="px-4 py-2 font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {segments.map((segment) => (
                  <tr key={segment.id} className="border-b border-[color:var(--color-line)] last:border-0">
                    <td className="px-4 py-2">
                      <a href={`/segments/${segment.id}`} className="font-medium underline-offset-2 hover:underline">
                        {segment.name}
                      </a>
                      <div className="text-[10px] text-[color:var(--color-muted)]">
                        {segment.definition.all.length} قاعدة
                      </div>
                    </td>
                    <td className="px-4 py-2">{segment.memberCount ?? '—'}</td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {segment.computedAt ? new Date(segment.computedAt).toLocaleString('ar') : 'لم تُحسب'}
                    </td>
                    <td className="px-4 py-2">
                      {segment.lastError ? (
                        <Badge tone="rejected">تعذّر الحساب</Badge>
                      ) : segment.stale ? (
                        <Badge tone="pending">تحتاج حسابًا</Badge>
                      ) : (
                        <Badge tone="approved">محسوبة</Badge>
                      )}
                    </td>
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

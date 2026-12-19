import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, { label: string; tone: 'approved' | 'pending' | 'neutral' | 'rejected' }> = {
  draft: { label: 'مسودة', tone: 'neutral' },
  sending: { label: 'قيد الإرسال', tone: 'pending' },
  sent: { label: 'أُرسلت', tone: 'approved' },
  cancelled: { label: 'ملغاة', tone: 'rejected' },
};

export default async function EmailPage() {
  const campaigns = (await api.emailCampaigns()) ?? [];
  const addresses = await api.contactAddresses('email');
  const addressCount = addresses?.length ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">حملات البريد</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          قالب بريد معتمد إلى عناوين موافقة، وسطر لكل مستلم يقول ما حدث له بالضبط: أُرسل، أو رُفض ولماذا. الإرسال يمر على
          مسار الإرسال الواحد، فالموافقة والقالب المعتمد وسقف التكرار تُطبَّق هناك.
        </p>
      </div>

      {addressCount === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>لا عناوين بريد بعد</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-[12px]">
            <p>
              النظام لا يحمل أي عنوان بريد حتى الآن، لذلك أي حملة بريد سيكون مستلموها صفرًا — وليس لأن الجمهور فارغ
              باختيارك.
            </p>
            <p className="text-[11px] text-[color:var(--color-muted)]">
              العناوين تصل من نماذج التسجيل في المرحلة السادسة، أو من الـCRM إذا أرجع عنوان بريد لكل عميل، أو تُضاف يدويًا من «أضف عناوين يدويًا» مع موافقة مصدرها الاستيراد.
              حتى ذلك الحين يبقى هذا القسم صادقًا: لا عناوين، ولا إرسال.
            </p>
            <p className="text-[11px] text-[color:var(--color-muted)]">
              قناة البريد نفسها تحتاج نطاق إرسال موثّقًا (SPF وDKIM وDMARC) قبل أن يخرج أي شيء؛ صفحة إعدادات البريد
              تعرض ما ينقص.
            </p>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex items-center gap-2">
        <a
          href="/email/new"
          className="rounded-[6px] bg-[color:var(--color-accent)] px-2 py-1 text-[11px] text-[color:var(--color-accent-ink)]"
        >
          حملة بريد جديدة
        </a>
        <a href="/email/import" className="rounded-[6px] border border-[color:var(--color-line)] px-2 py-1 text-[11px]">
          أضف عناوين يدويًا
        </a>
        <span className="text-[11px] text-[color:var(--color-muted)]">عناوين مسجَّلة: {addressCount}</span>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>الحملات ({campaigns.length})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[820px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الحملة</th>
                <th className="px-4 py-2 font-medium">المستلمون</th>
                <th className="px-4 py-2 font-medium">أُرسل</th>
                <th className="px-4 py-2 font-medium">رُفض</th>
                <th className="px-4 py-2 font-medium">فشل</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium">أُنشئت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {campaigns.map((campaign) => {
                const status = STATUS[campaign.status] ?? { label: statusLabel(campaign.status), tone: 'neutral' as const };
                return (
                  <tr key={campaign.id}>
                    <td className="px-4 py-2">
                      <a href={`/email/${campaign.id}`} className="hover:text-[color:var(--color-accent)]">
                        {campaign.name}
                      </a>
                    </td>
                    <td className="tabular px-4 py-2">{campaign.recipientCount}</td>
                    <td className="tabular px-4 py-2">{campaign.sentCount}</td>
                    <td className="tabular px-4 py-2">{campaign.skippedCount}</td>
                    <td className="tabular px-4 py-2">{campaign.failedCount}</td>
                    <td className="px-4 py-2">
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {campaign.createdAt.replace('T', ' ').slice(0, 16)}
                    </td>
                  </tr>
                );
              })}
              {campaigns.length === 0 ? (
                <tr>
                  <td className="px-4 py-3 text-[12px] text-[color:var(--color-muted)]" colSpan={7}>
                    لا حملات بريد بعد.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
          <p className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
            أربعة صفوف تاريخية مزروعة (48,120 و9,640 مستلمًا) لا تُعرض هنا: هي أرقام عرض من جدول تقارير البريد القديم،
            وليست حملات حقيقية. الحملات أعلاه فقط هي التي مرّت على مسار الإرسال.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

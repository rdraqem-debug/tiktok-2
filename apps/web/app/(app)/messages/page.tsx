import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { MessageCampaignForm } from '@/components/message-campaign-form';
import { activeAccount, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, { label: string; tone: 'approved' | 'pending' | 'neutral' | 'rejected' }> = {
  draft: { label: 'مسودة', tone: 'neutral' },
  sending: { label: 'قيد الإرسال', tone: 'pending' },
  sent: { label: 'أُرسلت', tone: 'approved' },
  cancelled: { label: 'ملغاة', tone: 'rejected' },
};

function when(value: string | null): string {
  return value ? value.replace('T', ' ').slice(0, 16) : '—';
}

export default async function MessagesPage() {
  const account = await activeAccount();
  const campaigns = await api.messageCampaigns();

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">حملات الرسائل</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          قالب معتمد واحد إلى شريحة محددة، وسطر لكل مستلم يقول ما حدث له بالضبط. الإرسال يمر على وحدة واتساب، فالموافقة
          والقالب المعتمد تُطبَّق هناك. الإرسال التجريبي يعرض النص لكل مستلم ولا يرسل شيئًا.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>الحملات ({campaigns?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[860px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الحملة</th>
                <th className="px-4 py-2 font-medium">القالب</th>
                <th className="px-4 py-2 font-medium">المستلمون</th>
                <th className="px-4 py-2 font-medium">أُرسل</th>
                <th className="px-4 py-2 font-medium">فشل</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium">أُنشئت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {(campaigns ?? []).map((campaign) => {
                const status = STATUS[campaign.status] ?? { label: campaign.status, tone: 'neutral' as const };
                return (
                  <tr key={campaign.id}>
                    <td className="px-4 py-2">
                      <a href={`/messages/${campaign.id}`} className="hover:text-[color:var(--color-accent)]">
                        {campaign.name}
                      </a>
                    </td>
                    <td className="px-4 py-2 text-[11px]" dir="ltr">
                      {campaign.templateName} ({campaign.templateLanguage})
                    </td>
                    <td className="tabular px-4 py-2">{campaign.recipientCount}</td>
                    <td className="tabular px-4 py-2">{campaign.sentCount}</td>
                    <td className="tabular px-4 py-2">{campaign.failedCount}</td>
                    <td className="px-4 py-2">
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{when(campaign.createdAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {(campaigns ?? []).length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا حملات بعد.</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>حملة جديدة</CardTitle>
        </CardHeader>
        <CardContent>
          <MessageCampaignForm accountId={account.id} />
        </CardContent>
      </Card>
    </div>
  );
}

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CampaignSend } from '@/components/campaign-send';
import { activeAccount, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

const RECIPIENT: Record<string, { label: string; tone: 'approved' | 'pending' | 'rejected' | 'neutral' }> = {
  pending: { label: 'بالانتظار', tone: 'neutral' },
  sending: { label: 'قيد الإرسال', tone: 'pending' },
  sent: { label: 'أُرسل', tone: 'approved' },
  failed: { label: 'فشل', tone: 'rejected' },
  skipped: { label: 'لم يُرسل', tone: 'neutral' },
  dry_run: { label: 'تجريبي', tone: 'pending' },
};

function when(value: string | null): string {
  return value ? value.replace('T', ' ').slice(0, 16) : '—';
}

export default async function MessageCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const account = await activeAccount();
  const { id } = await params;
  const campaign = await api.messageCampaign(id);
  if (!campaign) {
    return (
      <Card>
        <CardContent>
          <p className="text-[12px] text-[color:var(--color-muted)]">الحملة غير موجودة.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold">{campaign.name}</h1>
          <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
            قالب {campaign.templateName} ({campaign.templateLanguage}) · {campaign.recipientCount} مستلم · أُرسل{' '}
            {campaign.sentCount} · فشل {campaign.failedCount} · أُنشئت {when(campaign.createdAt)}
          </p>
        </div>
        <CampaignSend accountId={account.id} campaignId={campaign.id} status={campaign.status} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>المستلمون ({campaign.recipients.length})</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            لكل مستلم حالته، ونص ما سيصل، وسبب رفض الموصل إن رفض
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">المستلم</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium">النص</th>
                <th className="px-4 py-2 font-medium">سبب الرفض</th>
                <th className="px-4 py-2 font-medium">أُرسل في</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {campaign.recipients.map((recipient) => {
                const status = RECIPIENT[recipient.status] ?? { label: recipient.status, tone: 'neutral' as const };
                return (
                  <tr key={recipient.contactKey}>
                    <td className="px-4 py-2">
                      <div dir="ltr">{recipient.waId}</div>
                      {recipient.name ? (
                        <div className="text-[10px] text-[color:var(--color-muted)]">{recipient.name}</div>
                      ) : null}
                    </td>
                    <td className="px-4 py-2">
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{recipient.renderedBody ?? '—'}</td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-danger)]">
                      {recipient.refusalReason ?? (recipient.refusalCode ? recipient.refusalCode : '—')}
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{when(recipient.sentAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {campaign.recipients.length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">
              لا صفوف محفوظة بعد: المعاينة لا تكتب مستلمين، والإرسال الحقيقي يكتب صفًا لكل مستلم بحالته.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

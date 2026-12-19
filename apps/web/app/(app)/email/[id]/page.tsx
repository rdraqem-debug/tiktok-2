import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmailCampaignActions } from '@/components/email-campaign-actions';
import { RefusalBlock } from '@/components/refusal-block';
import { describeRefusal } from '@/lib/refusals';
import { activeAccount, api } from '@/lib/api';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, { label: string; tone: 'approved' | 'pending' | 'neutral' | 'rejected' }> = {
  draft: { label: 'مسودة', tone: 'neutral' },
  sending: { label: 'قيد الإرسال', tone: 'pending' },
  sent: { label: 'أُرسلت', tone: 'approved' },
  cancelled: { label: 'ملغاة', tone: 'rejected' },
};

const ROW: Record<string, { label: string; tone: 'approved' | 'pending' | 'neutral' | 'rejected' }> = {
  pending: { label: 'في الانتظار', tone: 'neutral' },
  sending: { label: 'قيد الإرسال', tone: 'pending' },
  sent: { label: 'أُرسل', tone: 'approved' },
  skipped: { label: 'رُفض', tone: 'rejected' },
  failed: { label: 'فشل', tone: 'rejected' },
};

export default async function EmailCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const account = await activeAccount();
  const { id } = await params;
  const campaign = await api.emailCampaign(id);
  if (!campaign) {
    return <p className="text-[12px] text-[color:var(--color-muted)]">الحملة غير موجودة.</p>;
  }
  const status = STATUS[campaign.status] ?? { label: statusLabel(campaign.status), tone: 'neutral' as const };

  return (
    <div className="flex flex-col gap-4">
      {campaign.lastRefusal ? (
        <div className="flex flex-col gap-1">
          <RefusalBlock
            refusal={describeRefusal(campaign.lastRefusal.code, campaign.lastRefusal.note)}
          />
          {campaign.lastRefusal.at ? (
            <span className="text-[10px] text-[color:var(--color-muted)]">
              آخر محاولة رُفضت: {new Date(campaign.lastRefusal.at).toLocaleString('ar')}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-base font-semibold">{campaign.name}</h1>
        <Badge tone={status.tone}>{status.label}</Badge>
        <span className="text-[11px] text-[color:var(--color-muted)]">
          مستلمون {campaign.recipientCount} · أُرسل {campaign.sentCount} · رُفض {campaign.skippedCount} · فشل{' '}
          {campaign.failedCount}
        </span>
        <a href="/email" className="ms-auto text-[11px] text-[color:var(--color-muted)]">
          رجوع
        </a>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>الإرسال</CardTitle>
        </CardHeader>
        <CardContent>
          <EmailCampaignActions accountId={account.id} campaignId={campaign.id} status={campaign.status} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>المستلمون ({campaign.recipients.length})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">العنوان</th>
                <th className="px-4 py-2 font-medium">الاسم</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium">سبب الرفض</th>
                <th className="px-4 py-2 font-medium">معرّف المزوّد</th>
                <th className="px-4 py-2 font-medium">أُرسل في</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {campaign.recipients.map((recipient) => {
                const row = ROW[recipient.status] ?? { label: statusLabel(recipient.status), tone: 'neutral' as const };
                return (
                  <tr key={recipient.id}>
                    <td className="px-4 py-2" dir="ltr">
                      {recipient.address ?? recipient.contactKey}
                    </td>
                    <td className="px-4 py-2">{recipient.name ?? '—'}</td>
                    <td className="px-4 py-2">
                      <Badge tone={row.tone}>{row.label}</Badge>
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {recipient.refusalReason ?? (recipient.refusalCode ? recipient.refusalCode : '—')}
                    </td>
                    <td className="px-4 py-2 text-[11px]" dir="ltr">
                      {recipient.providerMessageId ?? '—'}
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {recipient.sentAt ? recipient.sentAt.replace('T', ' ').slice(0, 16) : '—'}
                    </td>
                  </tr>
                );
              })}
              {campaign.recipients.length === 0 ? (
                <tr>
                  <td className="px-4 py-3 text-[12px] text-[color:var(--color-muted)]" colSpan={6}>
                    لا صفوف بعد: الإرسال ينشئ سطرًا لكل مستلم بحالته.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

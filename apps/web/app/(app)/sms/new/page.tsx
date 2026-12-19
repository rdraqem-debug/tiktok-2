import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmailCampaignForm } from '@/components/email-campaign-form';
import { activeAccount, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function NewEmailCampaignPage() {
  const account = await activeAccount();
  const templates = (await api.templates({ channel: 'sms' })) ?? [];
  const approved = templates.filter((template) => template.status === 'approved');
  const addresses = (await api.contactAddresses('sms')) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">حملة SMS جديدة</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          قالب SMS معتمد واحد، والأرقام المسجَّلة. «اعرض العدد والمعاينة» يحسب المستلمين ويعرض نص كل واحد قبل أي كتابة.
        </p>
      </div>
      {approved.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>لا قالب SMS معتمد</CardTitle>
          </CardHeader>
          <CardContent className="text-[12px]">
            <p>
              لا يمكن إنشاء حملة قبل اعتماد قالب SMS. أنشئ قالبًا من <a href="/templates/new" className="text-[color:var(--color-accent)]">مكتبة القوالب</a> ثم اعتمده.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>بيانات الحملة</CardTitle>
          </CardHeader>
          <CardContent>
            <EmailCampaignForm accountId={account.id} templates={approved} addressCount={addresses.length} channel="sms" />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

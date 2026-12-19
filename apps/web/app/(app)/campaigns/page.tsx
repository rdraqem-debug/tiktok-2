import { NeedsTikTok } from '@/components/provenance-banner';
import { ActionButton } from '@/components/actions';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CampaignForm } from '@/components/campaign-form';
import { activeAccount, api } from '@/lib/api';
import { AcquisitionCells, AcquisitionHeaders, AcquisitionLegend } from '@/components/acquisition';
import { BudgetChange } from './budget-change';

export const dynamic = 'force-dynamic';

export default async function CampaignsPage() {
  const account = await activeAccount();
  const campaigns = await api.campaigns();

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>الحملات</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            آخر 30 يوم · الإيقاف يُنشئ طلب تغيير، ولا يوقف الحملة مباشرة
          </span>
        </div>
        <CampaignForm accountId={account.id} />
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full min-w-[1180px] text-right text-[12px]">
          <thead className="text-[11px] text-[color:var(--color-muted)]">
            <tr className="border-b border-[color:var(--color-line)]">
              <th className="px-4 py-2 font-medium">الحملة</th>
              <th className="px-4 py-2 font-medium">الهدف</th>
              <th className="px-4 py-2 font-medium">الميزانية</th>
              <th className="px-4 py-2 font-medium">الإنفاق</th>
              <th className="px-4 py-2 font-medium">ظهور</th>
              <th className="px-4 py-2 font-medium">نقرات</th>
              <th className="px-4 py-2 font-medium">CTR</th>
              <th className="px-4 py-2 font-medium">تكلفة التحويل</th>
              <AcquisitionHeaders />
              <th className="px-4 py-2 font-medium">الحالة</th>
              <th className="px-4 py-2 font-medium" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[color:var(--color-line)]">
            {(campaigns ?? []).map((campaign) => (
              <tr key={campaign.id} className="hover:bg-[color:var(--color-surface-2)]">
                <td className="px-4 py-2">
                  <a href={`/campaigns/${campaign.id}`} className="hover:text-[color:var(--color-accent)]">
                    {campaign.name}
                  </a>
                </td>
                <td className="px-4 py-2 text-[color:var(--color-muted)]">{campaign.objective ?? '—'}</td>
                <td className="tabular px-4 py-2">{Number(campaign.budget ?? 0).toLocaleString()}</td>
                <td className="tabular px-4 py-2">{campaign.metrics.spend.toLocaleString()}</td>
                <td className="tabular px-4 py-2">{campaign.metrics.impressions.toLocaleString()}</td>
                <td className="tabular px-4 py-2">{campaign.metrics.clicks.toLocaleString()}</td>
                <td className="tabular px-4 py-2">{campaign.metrics.ctr}%</td>
                <td className="tabular px-4 py-2">{campaign.metrics.cpa || '—'}</td>
                <AcquisitionCells figures={campaign.acquisition} />
                <td className="px-4 py-2">
                  <Badge
                    tone={
                      campaign.status === 'ENABLE'
                        ? 'approved'
                        : campaign.status === 'READY'
                          ? 'pending'
                          : 'neutral'
                    }
                  >
                    {campaign.status === 'ENABLE'
                      ? 'نشطة'
                      : campaign.status === 'READY'
                        ? 'جاهزة للنشر'
                        : campaign.status === 'DRAFT'
                          ? 'مسودة'
                          : 'موقوفة'}
                  </Badge>
                </td>
                <td className="px-4 py-2">
                  <div className="flex flex-col items-start gap-2">
                    {campaign.status === 'DRAFT' || campaign.status === 'READY' ? (
                      <a
                        href={`/campaigns/${campaign.id}`}
                        className="text-[11px] text-[color:var(--color-accent)] hover:underline"
                      >
                        افتح المسودة
                      </a>
                    ) : campaign.status === 'ENABLE' ? (
                      <ActionButton
                        label="طلب إيقاف"
                        variant="outline"
                        path={`/accounts/${account.id}/campaigns/${campaign.id}/pause`}
                        body={{ reason: `إيقاف ${campaign.name}` }}
                        confirmText="إنشاء طلب إيقاف لهذه الحملة؟"
                      />
                    ) : (
                      <ActionButton
                        label="طلب تشغيل"
                        variant="outline"
                        path={`/accounts/${account.id}/campaigns/${campaign.id}/resume`}
                        body={{ reason: `تشغيل ${campaign.name}` }}
                        confirmText="إنشاء طلب تشغيل لهذه الحملة؟"
                      />
                    )}
                    <BudgetChange campaignId={campaign.id} current={Number(campaign.budget ?? 0)} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {(campaigns ?? []).length === 0 ? (
          <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا توجد حملات.</p>
        ) : null}
        <div className="px-4 pb-3">
          <AcquisitionLegend />
        </div>
      </CardContent>
    </Card>
  );
}

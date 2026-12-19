import { ActionButton } from '@/components/actions';
import { AdForm } from '@/components/ad-form';
import { AdGroupForm } from '@/components/adgroup-form';
import { AdPreview } from '@/components/ad-preview';
import { CampaignForm } from '@/components/campaign-form';
import { DeleteButton } from '@/components/delete-button';
import { DuplicateButton } from '@/components/duplicate-button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AcquisitionCells, AcquisitionHeaders, AcquisitionLegend, CostCell } from '@/components/acquisition';
import { MetricChart } from '@/components/metric-chart';
import { DEMO_ACCOUNT_ID, api } from '@/lib/api';
import type { EntityPerformance } from '@/lib/types';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

interface CampaignRow {
  id: string;
  name: string;
  objective: string | null;
  status: string;
  budget: string | null;
  budgetMode: string | null;
  startsAt: string | null;
  endsAt: string | null;
  destinationUrl: string | null;
  source: string;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

interface Targeting {
  geo?: string[];
  age?: string[];
  gender?: string;
  interests?: string[];
  placements?: string[];
  audienceId?: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'مسودة',
  READY: 'جاهزة للنشر',
  ENABLE: 'نشطة',
  DISABLE: 'موقوفة',
};

function when(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' });
}

function num(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function performanceOf(list: EntityPerformance[] | undefined, id: string): EntityPerformance | null {
  return list?.find((row) => row.id === id) ?? null;
}

function MetricsCells({ row }: { row: EntityPerformance | null }) {
  if (!row || !row.hasData) {
    return (
      <td colSpan={9} className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
        لا أرقام على هذا المستوى بعد
      </td>
    );
  }
  return (
    <>
      <td className="tabular px-4 py-2">{num(row.spend)}</td>
      <td className="tabular px-4 py-2">{num(row.impressions)}</td>
      <td className="tabular px-4 py-2">{num(row.clicks)}</td>
      <td className="tabular px-4 py-2">{row.ctr === null ? '—' : `${row.ctr}%`}</td>
      <td className="tabular px-4 py-2">{row.costPerResult === null ? '—' : num(row.costPerResult)}</td>
    </>
  );
}

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [detail, audiences, assets] = await Promise.all([api.campaign(id), api.audiences(), api.creativeAssets()]);

  if (!detail) {
    return (
      <Card>
        <CardContent>
          <p className="text-[12px] text-[color:var(--color-muted)]">الحملة غير موجودة.</p>
        </CardContent>
      </Card>
    );
  }

  const campaign = detail.campaign as unknown as CampaignRow;
  const isDraft = campaign.status === 'DRAFT';
  const deletable = campaign.status === 'DRAFT' || campaign.status === 'READY';
  const approvalNote = isDraft
    ? undefined
    : 'هذه الحملة تجاوزت المسودة: الحفظ يُنشئ طلب تغيير يُطبَّق بعد موافقة شخص آخر.';
  const spend = detail.series.map((point) => ({
    label: String(point.day).slice(5),
    value: Number(point.spend ?? 0),
  }));
  const audienceOptions = (audiences ?? []).map((audience) => ({
    id: audience.id,
    name: audience.name,
    size: Number(audience.size ?? 0),
  }));
  const assetOptions = (assets ?? []).map((asset) => ({
    id: asset.id,
    name: asset.name,
    kind: asset.kind,
    width: asset.width,
    height: asset.height,
    byteSize: asset.byteSize,
    dataUrl: asset.dataUrl,
    url: asset.url,
  }));

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>{campaign.name}</CardTitle>
            <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">
              {campaign.objective} · ميزانية {Number(campaign.budget ?? 0).toLocaleString()} ر.س ·{' '}
              {campaign.budgetMode === 'total' ? 'إجمالية' : 'يومية'} · الوجهة{' '}
              <span dir="ltr">{campaign.destinationUrl ?? '—'}</span>
            </p>
            <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">
              من {campaign.startsAt ? String(campaign.startsAt).slice(0, 10) : '—'} إلى{' '}
              {campaign.endsAt ? String(campaign.endsAt).slice(0, 10) : '—'} · أنشأها {campaign.createdBy ?? '—'} ·{' '}
              آخر تعديل {when(campaign.updatedAt)} بواسطة {campaign.updatedBy ?? '—'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={campaign.status === 'ENABLE' ? 'approved' : campaign.status === 'READY' ? 'pending' : 'neutral'}>
              {statusLabel(campaign.status)}
            </Badge>
            <DuplicateButton
              path={`/accounts/${DEMO_ACCOUNT_ID}/campaigns/${campaign.id}/duplicate`}
              label="تكرار الحملة"
              confirmText="إنشاء نسخة مسودة من الحملة بكل مجموعاتها وإعلاناتها؟"
              redirectTo="newCampaign"
            />
            {campaign.status === 'DRAFT' ? (
              <ActionButton
                label="اجعلها جاهزة للنشر"
                variant="outline"
                path={`/accounts/${DEMO_ACCOUNT_ID}/campaigns/${campaign.id}/ready`}
                confirmText="تحويل المسودة إلى جاهزة للنشر؟ تحتاج مجموعة إعلانية وإعلاناً واحداً على الأقل."
              />
            ) : null}
            {campaign.status === 'READY' ? (
              <ActionButton
                label="نشر"
                path={`/accounts/${DEMO_ACCOUNT_ID}/campaigns/${campaign.id}/publish`}
                confirmText="النشر يُنشئ طلب تغيير يحتاج موافقة ثانية، وينتظر ربط حساب تيك توك. أنشئ الطلب؟"
              />
            ) : null}
            {campaign.status === 'ENABLE' ? (
              <ActionButton
                label="طلب إيقاف"
                variant="outline"
                path={`/accounts/${DEMO_ACCOUNT_ID}/campaigns/${campaign.id}/pause`}
                body={{ reason: `إيقاف ${campaign.name}` }}
                confirmText="إنشاء طلب إيقاف لهذه الحملة؟"
              />
            ) : null}
            {deletable ? (
              <DeleteButton
                path={`/accounts/${DEMO_ACCOUNT_ID}/campaigns/${campaign.id}`}
                label="حذف الحملة"
                confirmText="حذف الحملة وكل مجموعاتها وإعلاناتها؟ لا يمكن الرجوع."
                redirectTo="/campaigns"
              />
            ) : null}
          </div>
        </CardHeader>
        {campaign.status === 'READY' ? (
          <CardContent className="border-t border-[color:var(--color-line)] py-3">
            <p className="text-[11px] text-[color:var(--color-warn)]">
              النشر لا ينشر شيئاً الآن: يُنشئ طلب تغيير بانتظار موافقة ثانية، ثم ينتظر ربط حساب تيك توك.
            </p>
          </CardContent>
        ) : null}
        <CardContent>
          {spend.length > 0 ? (
            <MetricChart title="الإنفاق اليومي" points={spend} />
          ) : (
            <p className="text-[12px] text-[color:var(--color-muted)]">
              لا بيانات إنفاق لهذه الحملة بعد. تُقرأ الأرقام من حساب تيك توك بعد ربطه.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>تعديل بيانات الحملة</CardTitle>
            <span className="text-[11px] text-[color:var(--color-muted)]">
              {isDraft
                ? 'مسودة: كل حفظ يُطبَّق فوراً ويُكتب في سجل التدقيق'
                : 'حملة جاهزة أو قائمة: كل حفظ يُنشئ طلب تغيير بانتظار موافقة'}
            </span>
          </div>
        </CardHeader>
        <CardContent>
          <CampaignForm
            accountId={DEMO_ACCOUNT_ID}
            approvalNote={approvalNote}
            campaign={{
              id: campaign.id,
              name: campaign.name,
              objective: campaign.objective,
              budget: campaign.budget,
              budgetMode: campaign.budgetMode,
              startsAt: campaign.startsAt,
              endsAt: campaign.endsAt,
              destinationUrl: campaign.destinationUrl,
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>ماذا اشترى الإنفاق</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            الحملة · {detail.acquisition?.leads ?? 0} ليد · {detail.acquisition?.bookings ?? 0} حجز
          </span>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-3 text-[12px] md:grid-cols-5">
            <div>
              <dt className="text-[11px] text-[color:var(--color-muted)]">ليدز (آخر لمسة)</dt>
              <dd className="tabular mt-0.5 text-base font-semibold">{detail.acquisition?.leads ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-[color:var(--color-muted)]">تكلفة الليد</dt>
              <dd className="tabular mt-0.5 text-base font-semibold">
                <CostCell value={detail.acquisition?.costPerLead} note={detail.acquisition?.costPerLeadNote} />
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[color:var(--color-muted)]">حجوزات مؤكدة</dt>
              <dd className="tabular mt-0.5 text-base font-semibold">{detail.acquisition?.bookings ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-[color:var(--color-muted)]">تكلفة الحجز</dt>
              <dd className="tabular mt-0.5 text-base font-semibold">
                <CostCell value={detail.acquisition?.costPerBooking} note={detail.acquisition?.costPerBookingNote} />
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[color:var(--color-muted)]">إيراد الحجوزات</dt>
              <dd className="tabular mt-0.5 text-base font-semibold">
                {(detail.acquisition?.revenue ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </dd>
            </div>
          </dl>
          <AcquisitionLegend />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>المجموعات الإعلانية ({detail.adGroups.length})</CardTitle>
          {isDraft ? <AdGroupForm accountId={DEMO_ACCOUNT_ID} campaignId={campaign.id} audiences={audienceOptions} /> : null}
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[1420px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">المجموعة</th>
                <th className="px-4 py-2 font-medium">الاستهداف</th>
                <th className="px-4 py-2 font-medium">الجمهور</th>
                <th className="px-4 py-2 font-medium">الميزانية</th>
                <th className="px-4 py-2 font-medium">الإنفاق</th>
                <th className="px-4 py-2 font-medium">ظهور</th>
                <th className="px-4 py-2 font-medium">نقرات</th>
                <th className="px-4 py-2 font-medium">CTR</th>
                <th className="px-4 py-2 font-medium">تكلفة النتيجة</th>
                <AcquisitionHeaders />
                <th className="px-4 py-2 font-medium">أضافها</th>
                <th className="px-4 py-2 font-medium" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {detail.adGroups.map((group) => {
                const targeting = (group.targeting ?? {}) as Targeting;
                const row = group as unknown as { createdBy?: string | null; createdAt?: string | null };
                return (
                  <tr key={group.id} className="align-top">
                    <td className="px-4 py-2">
                      {group.name}
                      <span className="ms-2 text-[11px] text-[color:var(--color-muted)]">{statusLabel(group.status)}</span>
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {(targeting.geo ?? []).join(', ')} · {(targeting.age ?? []).join('/')} ·{' '}
                      {targeting.gender === 'male' ? 'رجال' : targeting.gender === 'female' ? 'نساء' : 'الجميع'} ·{' '}
                      {(targeting.placements ?? []).join(', ')}
                      {(targeting.interests ?? []).length > 0 ? ` · ${(targeting.interests ?? []).join(', ')}` : ''}
                    </td>
                    <td className="px-4 py-2 text-[11px]">
                      {targeting.audienceId
                        ? (audienceOptions.find((option) => option.id === targeting.audienceId)?.name ?? targeting.audienceId)
                        : '—'}
                    </td>
                    <td className="tabular px-4 py-2">{group.budget ? Number(group.budget).toLocaleString() : '—'}</td>
                    <MetricsCells row={performanceOf(detail.performance?.groups, group.id)} />
                    <AcquisitionCells figures={performanceOf(detail.performance?.groups, group.id)?.acquisition} />
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {row.createdBy ?? '—'} · {when(row.createdAt)}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex flex-col items-start gap-2">
                        <AdGroupForm
                          accountId={DEMO_ACCOUNT_ID}
                          campaignId={campaign.id}
                          audiences={audienceOptions}
                          approvalNote={approvalNote}
                          group={{
                            id: group.id,
                            name: group.name,
                            targeting: targeting as never,
                            budget: group.budget,
                          }}
                        />
                        <DuplicateButton
                          path={`/accounts/${DEMO_ACCOUNT_ID}/ad-groups/${group.id}/duplicate`}
                          label="تكرار المجموعة"
                          confirmText="إنشاء نسخة مسودة من المجموعة وإعلاناتها؟"
                        />
                        {deletable ? (
                          <DeleteButton
                            path={`/accounts/${DEMO_ACCOUNT_ID}/ad-groups/${group.id}`}
                            confirmText="حذف المجموعة وإعلاناتها؟"
                          />
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {detail.adGroups.length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا مجموعات بعد. أضف مجموعة إعلانية لتضع الاستهداف.</p>
          ) : null}
        </CardContent>
      </Card>

      {detail.adGroups.map((group) => {
        const ads = detail.ads.filter((ad) => ad.adGroupId === group.id);
        return (
          <Card key={`ads-${group.id}`}>
            <CardHeader>
              <CardTitle>إعلانات {group.name} ({ads.length})</CardTitle>
              {isDraft ? <AdForm accountId={DEMO_ACCOUNT_ID} adGroupId={group.id} assets={assetOptions} /> : null}
            </CardHeader>
            <CardContent>
              {ads.length === 0 ? (
                <p className="text-[12px] text-[color:var(--color-muted)]">لا إعلانات في هذه المجموعة بعد.</p>
              ) : (
                <ul className="divide-y divide-[color:var(--color-line)]">
                  {ads.map((ad) => {
                    const creative = (ad.creative ?? {}) as {
                      hook?: string;
                      cta?: string;
                      landingUrl?: string;
                      creativeUrl?: string;
                      upload?: { dataUrl?: string; name?: string | null };
                    };
                    const meta = ad as unknown as { createdBy?: string | null; createdAt?: string | null };
                    const metrics = performanceOf(detail.performance?.ads, ad.id);
                    return (
                      <li key={ad.id} className="flex flex-wrap items-start justify-between gap-4 py-3 text-[12px]">
                        <div className="flex min-w-0 items-start gap-3">
                          <AdPreview name={ad.name} creative={creative} width={104} />
                          <div className="min-w-0">
                            <p className="font-medium">
                              {ad.name}{' '}
                              <span className="text-[11px] text-[color:var(--color-muted)]">
                                {statusLabel(ad.status)}
                              </span>
                            </p>
                            <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">{creative.hook}</p>
                            <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">
                              {creative.cta} · <span dir="ltr">{creative.landingUrl}</span>
                            </p>
                            <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">
                              إنفاق {metrics?.hasData ? num(metrics.spend) : '—'} · ظهور{' '}
                              {metrics?.hasData ? num(metrics.impressions) : '—'} · نقرات{' '}
                              {metrics?.hasData ? num(metrics.clicks) : '—'} · CTR{' '}
                              {metrics?.hasData && metrics.ctr !== null ? `${metrics.ctr}%` : '—'} · تكلفة النتيجة{' '}
                              {metrics?.hasData && metrics.costPerResult !== null ? num(metrics.costPerResult) : '—'}
                            </p>
                            <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">
                              ليدز {metrics?.acquisition ? metrics.acquisition.leads : '—'} · تكلفة الليد{' '}
                              <CostCell
                                value={metrics?.acquisition?.costPerLead}
                                note={metrics?.acquisition?.costPerLeadNote}
                              />{' '}
                              · حجوزات {metrics?.acquisition ? metrics.acquisition.bookings : '—'} · تكلفة الحجز{' '}
                              <CostCell
                                value={metrics?.acquisition?.costPerBooking}
                                note={metrics?.acquisition?.costPerBookingNote}
                              />
                            </p>
                            <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">
                              {meta.createdBy ?? '—'} · {when(meta.createdAt)}
                              {creative.upload?.name
                                ? ` · ملف: ${creative.upload.name}`
                                : creative.creativeUrl
                                  ? ' · رابط إبداع'
                                  : ''}
                              {ad.creativeAssetId ? ' · من المكتبة' : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-col items-start gap-2">
                          <AdForm
                            accountId={DEMO_ACCOUNT_ID}
                            adGroupId={group.id}
                            assets={assetOptions}
                            approvalNote={approvalNote}
                            ad={{
                              id: ad.id,
                              name: ad.name,
                              creative: {
                                hook: creative.hook,
                                cta: creative.cta,
                                landingUrl: creative.landingUrl,
                                creativeUrl: creative.creativeUrl,
                                upload: creative.upload,
                              },
                            }}
                          />
                          <DuplicateButton
                            path={`/accounts/${DEMO_ACCOUNT_ID}/ads/${ad.id}/duplicate`}
                            label="تكرار الإعلان"
                            confirmText="إنشاء نسخة مسودة من الإعلان بنفس الإبداع والنص؟"
                          />
                          {deletable ? (
                            <DeleteButton path={`/accounts/${DEMO_ACCOUNT_ID}/ads/${ad.id}`} confirmText="حذف الإعلان؟" />
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

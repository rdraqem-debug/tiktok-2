import { NeedsTikTok } from '@/components/provenance-banner';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AssetUploadForm } from '@/components/asset-upload-form';
import { CreativeDraftForm, EditCreative } from '@/components/creative-form';
import { RunPolicyCheck } from '@/components/run-policy-check';
import { activeAccount, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

const policyTone: Record<string, 'approved' | 'pending' | 'rejected'> = {
  passed: 'approved',
  warning: 'pending',
  blocked: 'rejected',
  unchecked: 'pending',
};

const policyLabel: Record<string, string> = {
  passed: 'مطابق',
  warning: 'تحذير',
  blocked: 'موقوف',
  unchecked: 'لم يُفحص',
};

export default async function CreativesPage() {
  const account = await activeAccount();
  const [creativesRaw, campaigns, issues, assets] = await Promise.all([
    api.creatives(),
    api.campaigns(),
    api.policyIssues(),
    api.creativeAssets(),
  ]);
  const creatives = creativesRaw ?? [];
  const issuesByAd = new Map<string, typeof issues>();
  for (const issue of issues ?? []) {
    const bucket = issuesByAd.get(issue.adId) ?? [];
    bucket.push(issue);
    issuesByAd.set(issue.adId, bucket);
  }
  const counts = creatives.reduce<Record<string, number>>((acc, creative) => {
    acc[creative.policyStatus] = (acc[creative.policyStatus] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="flex flex-col gap-4">
      <NeedsTikTok what="نصوص الإعلانات الحقيقية وفحص السياسات عليها" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(['passed', 'warning', 'blocked', 'unchecked'] as const).map((status) => (
          <Card key={status}>
            <CardContent>
              <p className="text-[11px] text-[color:var(--color-muted)]">{policyLabel[status]}</p>
              <p className="tabular mt-1 text-xl font-semibold">{counts[status] ?? 0}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>ملفات الإبداعات ({assets?.length ?? 0})</CardTitle>
            <span className="text-[11px] text-[color:var(--color-muted)]">
              الصور والفيديو المحفوظة مع مقاساتها؛ الإعلان يختار منها بدل رفع الملف مرة أخرى
            </span>
          </div>
          <AssetUploadForm accountId={account.id} />
        </CardHeader>
        <CardContent>
          {(assets ?? []).length === 0 ? (
            <p className="text-[12px] text-[color:var(--color-muted)]">لا ملفات بعد. أضف صورة أو فيديو ليظهر هنا.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {(assets ?? []).map((asset) => (
                <li
                  key={asset.id}
                  className="overflow-hidden rounded-[10px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)]"
                >
                  <div className="flex h-24 items-center justify-center overflow-hidden bg-black/40">
                    {asset.dataUrl && asset.kind !== 'video' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={asset.dataUrl} alt={asset.name} className="h-full w-full object-cover" />
                    ) : (
                      <span className="text-[10px] text-[color:var(--color-muted)]">
                        {asset.kind === 'video' ? 'فيديو' : 'ملف محفوظ'}
                      </span>
                    )}
                  </div>
                  <div className="p-2">
                    <p className="truncate text-[11px]">{asset.name}</p>
                    <p className="mt-1 text-[10px] text-[color:var(--color-muted)]">
                      {asset.width && asset.height ? `${asset.width}×${asset.height}` : 'المقاس غير معروف'} ·{' '}
                      {asset.byteSize
                        ? asset.byteSize < 1024
                          ? 'أقل من 1 ك.ب'
                          : `${Math.round(asset.byteSize / 1024)} ك.ب`
                        : asset.url
                          ? 'رابط'
                          : '—'}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>نصوص الإبداعات ({creatives.length})</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            كل إبداع بحالته في بوابة السياسات؛ الفحص يقرأ نص الإعلان ويقارنه بجدول القواعد
          </span>
        </CardHeader>
        <CardContent className="border-b border-[color:var(--color-line)] pb-3">
          <CreativeDraftForm
            accountId={account.id}
            campaigns={(campaigns ?? []).map((campaign) => ({ id: campaign.id, name: campaign.name }))}
          />
          <p className="mt-2 text-[11px] text-[color:var(--color-muted)]">
            المسودة داخلية: تُحفظ عندنا فقط ولا تُنشر إلى TikTok. الإبداعات القادمة من TikTok للقراءة فقط.
          </p>
        </CardContent>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الإبداع</th>
                <th className="px-4 py-2 font-medium">النوع</th>
                <th className="px-4 py-2 font-medium">الجملة الافتتاحية</th>
                <th className="px-4 py-2 font-medium">الإجراء</th>
                <th className="px-4 py-2 font-medium">المدة</th>
                <th className="px-4 py-2 font-medium">الإجهاد</th>
                <th className="px-4 py-2 font-medium">السياسات</th>
                <th className="px-4 py-2 font-medium">آخر فحص</th>
                <th className="px-4 py-2 font-medium">الملاحظات</th>
                <th className="px-4 py-2 font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {creatives.map((creative) => (
                <tr key={creative.id}>
                  <td className="px-4 py-2">{creative.name}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {creative.type === 'video' ? 'فيديو' : creative.type === 'image' ? 'صورة' : (creative.type ?? '—')}
                  </td>
                  <td className="px-4 py-2 text-[11px]">{creative.hook ?? '—'}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{creative.cta ?? '—'}</td>
                  <td className="tabular px-4 py-2 text-[11px]">{creative.duration ? `${creative.duration}ث` : '—'}</td>
                  <td className="tabular px-4 py-2 text-[11px]">{creative.fatigue === null ? '—' : creative.fatigue.toFixed(2)}</td>
                  <td className="px-4 py-2">
                    <Badge tone={policyTone[creative.policyStatus] ?? 'pending'}>
                      {policyLabel[creative.policyStatus] ?? creative.policyStatus}
                      {creative.issueCount > 0 ? ` · ${creative.issueCount}` : ''}
                    </Badge>
                  </td>
                  <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {creative.policyCheckedAt
                      ? new Date(creative.policyCheckedAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })
                      : '—'}
                  </td>
                  <td className="px-4 py-2 text-[11px]">
                    {(issuesByAd.get(creative.id) ?? []).length === 0 ? (
                      <span className="text-[color:var(--color-muted)]">—</span>
                    ) : (
                      <ul className="flex flex-col gap-0.5">
                        {(issuesByAd.get(creative.id) ?? []).map((issue) => (
                          <li key={`${issue.adId}-${issue.ruleCode}`} className="text-[color:var(--color-muted)]">
                            <span className={issue.severity === 'block' ? 'text-[color:var(--color-danger)]' : 'text-[color:var(--color-warn)]'}>
                              {issue.severity === 'block' ? 'مانع' : 'تحذير'}
                            </span>{' '}
                            {issue.title}
                            {issue.matchedText ? ` · «${issue.matchedText}»` : ''}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="px-4 py-2">
                    <span className="flex items-center gap-2">
                      <RunPolicyCheck adId={creative.id} accountId={account.id} />
                      {creative.isDraft ? (
                        <EditCreative
                          accountId={account.id}
                          creative={{
                            id: creative.id,
                            name: creative.name,
                            type: creative.type,
                            hook: creative.hook,
                            cta: creative.cta,
                            duration: creative.duration,
                          }}
                        />
                      ) : null}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {creatives.length === 0 ? <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا توجد إبداعات لهذا الحساب.</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}

import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { ArchiveButton } from '@/components/archive-button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AudienceEditor } from './audience-editor';
import { AudienceForm } from './audience-form';
import { activeAccount, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

const kindLabel: Record<string, string> = {
  custom: 'مخصص',
  lookalike: 'مشابه',
  exclusion: 'استبعاد',
};

const originLabel: Record<string, { label: string; tone: 'approved' | 'pending' | 'rejected' }> = {
  local: { label: 'مسودة محلية', tone: 'pending' },
  demo_seed: { label: 'بيانات تجريبية', tone: 'approved' },
  unknown_legacy: { label: 'قديم غير موثّق', tone: 'rejected' },
  synced: { label: 'مزامن من تيك توك', tone: 'approved' },
};

/** A stored number from before measurements were recorded: never shown as measured. */
function storedButUnverified(origin: string, size: number | null) {
  if (size === null || size === undefined) return null;
  if (origin === 'demo_seed') return `قيمة مثال من البذرة: ${size.toLocaleString()} — ليست قياسًا`;
  if (origin === 'synced') return `قيمة من المصدر: ${size.toLocaleString()}`;
  return `قيمة تاريخية غير موثّقة: ${size.toLocaleString()} — ليست قياسًا`;
}

export default async function AudiencesPage({
  searchParams,
}: {
  searchParams?: Promise<{ includeArchived?: string }>;
}) {
  const account = await activeAccount();
  // Next 16 hands searchParams over as a promise; reading it without awaiting
  // leaves the toggle stuck on "hide archived" forever.
  const params = (await searchParams) ?? {};
  const includeArchived = params.includeArchived === '1';
  const audiences = (await api.audiences(account.id, includeArchived)) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>الجماهير ({audiences.length})</CardTitle>
          <span className="flex items-center gap-3 text-[11px] text-[color:var(--color-muted)]">
            عمود الحجم لا يعرض إلا قياسًا مسجّلًا. الاستبعاد إعداد داخلي لا يُطبَّق على تيك توك.
            <Link
              href={includeArchived ? '/audiences' : '/audiences?includeArchived=1'}
              className="text-[color:var(--color-accent)] hover:underline"
            >
              {includeArchived ? 'إخفاء المؤرشف' : 'إظهار المؤرشف'}
            </Link>
          </span>
        </CardHeader>
        <AudienceForm accountId={account.id} />
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[1040px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الجمهور</th>
                <th className="px-4 py-2 font-medium">النوع</th>
                <th className="px-4 py-2 font-medium">الأصل</th>
                <th className="px-4 py-2 font-medium">الحجم المقيس</th>
                <th className="px-4 py-2 font-medium">آخر قياس مسجّل</th>
                <th className="px-4 py-2 font-medium">قيمة مخزّنة غير متحققة</th>
                <th className="px-4 py-2 font-medium">استبعاد (داخلي)</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium">تعديل</th>
                <th className="px-4 py-2 font-medium">أرشفة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {audiences.map((audience) => {
                const originKey = audience.origin ?? 'unknown_legacy';
                const origin = originLabel[originKey] ?? originLabel.unknown_legacy;
                const history = audience.sizeHistory ?? [];
                const last = history.length > 0 ? history[history.length - 1] : null;
                const legacy = originKey === 'local' ? null : storedButUnverified(originKey, audience.size ?? null);
                const local = originKey === 'local';
                return (
                  <tr key={audience.id} className="align-top">
                    <td className="px-4 py-2">{audience.name}</td>
                    <td className="px-4 py-2 text-[color:var(--color-muted)]">{kindLabel[audience.kind] ?? 'غير معروف'}</td>
                    <td className="px-4 py-2">
                      <Badge tone={origin.tone}>{origin.label}</Badge>
                    </td>
                    <td className="tabular px-4 py-2">
                      {last ? (
                        last.size.toLocaleString()
                      ) : (
                        <span className="text-[11px] text-[color:var(--color-muted)]">غير مقيس</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {last ? `${last.day} — قياس يدوي${last.actor ? `، ${last.actor}` : ''}` : 'لا يوجد قياس مسجّل'}
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{legacy ?? '—'}</td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {audience.excluded ? 'نعم — داخلي فقط' : '—'}
                    </td>
                    <td className="px-4 py-2">
                      <Badge tone={audience.status === 'ready' ? 'approved' : 'pending'}>
                        {audience.status === 'ready' ? 'جاهز' : audience.status === 'draft' ? 'مسودة' : audience.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-2">
                      <AudienceEditor
                        accountId={account.id}
                        audienceId={audience.id}
                        name={audience.name}
                        excluded={audience.excluded ?? false}
                        canEditName={local}
                      />
                    </td>
                    <td className="px-4 py-2">
                      <ArchiveButton
                        path={`/api/accounts/${account.id}/audiences/${audience.id}`}
                        archived={Boolean(audience.archivedAt)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {audiences.length === 0 ? <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا توجد جماهير.</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}

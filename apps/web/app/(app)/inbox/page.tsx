import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { requireSession } from '../settings/crm/store';

export const dynamic = 'force-dynamic';

const STATE_LABEL: Record<string, string> = {
  open: 'مفتوحة',
  pending: 'معلّقة',
  closed: 'مغلقة',
};

const STATE_TONE: Record<string, 'approved' | 'pending' | 'neutral'> = {
  open: 'approved',
  pending: 'pending',
  closed: 'neutral',
};

function when(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-EG-u-nu-latn', {
    timeZone: 'Africa/Cairo',
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export default async function InboxPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string; assignee?: string; q?: string }>;
}) {
  await requireSession();
  const params = (await searchParams) ?? {};
  const state = params.state === 'pending' || params.state === 'closed' ? params.state : params.state === 'all' ? undefined : 'open';
  const rows = (await api.inbox(undefined, { state, assignee: params.assignee, q: params.q })) ?? [];

  const total = rows.length;
  const unread = rows.filter((row) => row.unread > 0).length;
  const attributed = rows.filter((row) => row.attribution?.known).length;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>المحادثات</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            الرسائل من سجل واتساب الرسمي، والعميل من الـCRM — لا نسخة ثانية هنا
          </span>
        </CardHeader>
        <CardContent className="grid gap-3 text-[12px] md:grid-cols-4">
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">محادثات في القائمة</p>
            <p className="text-2xl font-semibold">{total}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">فيها غير مقروء</p>
            <p className="text-2xl font-semibold">{unread}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">مصدرها إعلان معروف</p>
            <p className="text-2xl font-semibold">{attributed}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">الحالة المعروضة</p>
            <p className="text-[12px]">{state ? STATE_LABEL[state] : 'الكل'}</p>
          </div>
        </CardContent>
        <CardContent className="flex flex-wrap items-center gap-2 border-t border-[color:var(--color-line)] py-3">
          {[
            { key: 'open', label: 'مفتوحة' },
            { key: 'pending', label: 'معلّقة' },
            { key: 'closed', label: 'مغلقة' },
            { key: 'all', label: 'الكل' },
          ].map((tab) => {
            const active = (state ?? 'all') === tab.key;
            return (
              <a
                key={tab.key}
                href={`/inbox?state=${tab.key}`}
                className={`rounded-full border px-3 py-1 text-[11px] ${
                  active
                    ? 'border-[color:var(--color-accent)] text-[color:var(--color-accent)]'
                    : 'border-[color:var(--color-line)] text-[color:var(--color-muted)]'
                }`}
              >
                {tab.label}
              </a>
            );
          })}
          <form action="/inbox" className="ms-auto flex items-center gap-2">
            <input type="hidden" name="state" value={state ?? 'all'} />
            <input
              name="q"
              defaultValue={params.q ?? ''}
              placeholder="ابحث في نص الرسائل أو اسم العميل"
              className="w-64 rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1 text-[12px]"
            />
            <button type="submit" className="rounded-[8px] border border-[color:var(--color-line)] px-3 py-1 text-[11px]">
              بحث
            </button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">العميل</th>
                <th className="px-4 py-2 font-medium">الرقم</th>
                <th className="px-4 py-2 font-medium">آخر رسالة</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium">المسؤول</th>
                <th className="px-4 py-2 font-medium">المصدر الإعلاني</th>
                <th className="px-4 py-2 font-medium">غير مقروء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-[12px] text-[color:var(--color-muted)]">
                    لا محادثات في هذا التصنيف بعد. تظهر المحادثة هنا بمجرد وصول رسالة واتساب للرقم.
                  </td>
                </tr>
              ) : null}
              {rows.map((row) => (
                <tr key={row.handle} className="hover:bg-[color:var(--color-surface-2)]">
                  <td className="px-4 py-2">
                    <a href={`/inbox/${row.handle}`} className="font-medium underline-offset-2 hover:underline">
                      {row.contact?.name || row.contactName || 'بدون اسم في الـCRM'}
                    </a>
                    {row.contact ? (
                      <span className="ms-2 text-[10px] text-[color:var(--color-muted)]">{row.contact.stage}</span>
                    ) : (
                      <span className="ms-2 text-[10px] text-[color:var(--color-muted)]">غير موجود في الـCRM</span>
                    )}
                  </td>
                  <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {row.contact?.phone ?? `+${row.handle}`}
                  </td>
                  <td className="max-w-[280px] px-4 py-2">
                    <span className="block truncate text-[11px]">{row.lastMessage?.body ?? '—'}</span>
                    <span className="text-[10px] text-[color:var(--color-muted)]">{when(row.lastMessage?.at ?? null)}</span>
                  </td>
                  <td className="px-4 py-2">
                    <Badge tone={STATE_TONE[row.state] ?? 'neutral'}>{STATE_LABEL[row.state] ?? row.state}</Badge>
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {row.assignee ? row.assignee.replace('user:', '') : 'غير مسندة'}
                  </td>
                  <td className="px-4 py-2 text-[11px]">
                    {row.attribution?.known ? (
                      <span>
                        {row.attribution.ad?.campaignName}
                        <span className="text-[color:var(--color-muted)]"> / {row.attribution.ad?.adName}</span>
                      </span>
                    ) : row.attribution ? (
                      <span className="text-[color:var(--color-warn)]">غير معروف</span>
                    ) : (
                      <span className="text-[color:var(--color-muted)]">لم تُسجّل إحالة</span>
                    )}
                  </td>
                  <td className="px-4 py-2">
                    {row.unread > 0 ? <Badge tone="pending">{row.unread}</Badge> : <span className="text-[11px] text-[color:var(--color-muted)]">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { activeAccount, api } from '@/lib/api';
import { SiteForm } from './site-form';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

const MATCH_NOTE: Record<string, string> = {
  matched_by_ctwa_clid: 'طابقت ضغطة الإعلان (ctwa_clid)',
  matched_by_phone: 'طابقت رقم الهاتف',
  contact_known_but_no_attribution: 'الرقم معروف لكن بلا نسبة إعلانية',
  ttclid_not_resolvable_here: 'ttclid لا يمكن ربطه من سجلاتنا',
  named_by_caller_only: 'الحملة جاءت من المرسل نفسه، لا من مطابقة',
  unmatched: 'لم تُطابق',
};

const FORWARD: Record<string, { label: string; tone: 'approved' | 'pending' | 'failed' | 'neutral' }> = {
  not_connected: { label: 'لم يُرسل — TikTok Events API غير مربوط', tone: 'pending' },
  queued: { label: 'في قائمة الانتظار', tone: 'pending' },
  sent: { label: 'أُرسل إلى TikTok', tone: 'approved' },
  failed: { label: 'فشل الإرسال', tone: 'failed' },
  skipped: { label: 'لم يُرسل — لا معرّفات', tone: 'neutral' },
};

function readParam(value: string | string[] | undefined): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return '';
}

function when(value: string): string {
  return value.replace('T', ' ').slice(0, 16);
}

function identifiersOf(identifiers: Record<string, unknown>): string {
  const parts: string[] = [];
  if (identifiers.ctwaClid) parts.push('ctwa_clid');
  if (identifiers.ttclid) parts.push('ttclid');
  if (identifiers.phone) parts.push('هاتف');
  if (identifiers.email) parts.push('بريد');
  if (identifiers.campaignId) parts.push('حملة من المرسل');
  return parts.length > 0 ? parts.join(' · ') : 'لا معرّفات';
}

export default async function TrackingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const account = await activeAccount();
  const params = await searchParams;
  const matchedParam = readParam(params.matched);
  const matched = matchedParam === 'yes' || matchedParam === 'no' ? matchedParam : undefined;
  const eventName = readParam(params.eventName).trim();

  const [sites, events] = await Promise.all([
    api.trackingSites(),
    api.trackingEvents({ ...(matched ? { matched } : {}), ...(eventName ? { eventName } : {}), limit: 100 }),
  ]);

  const rows = events ?? [];
  // "طابقت" means matched to a campaign. A phone we recognise but never saw
  // with an ad is its own state, and the screen says that instead of counting
  // it as a match.
  const isAttributed = (note: string | null) => note === 'matched_by_ctwa_clid' || note === 'matched_by_phone';
  const matchedCount = rows.filter((row) => isAttributed(row.matchNote)).length;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">التتبع</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          الأحداث التي وصلت من موقعنا أولًا، وما طابقناه وما لم نطابقه. البريد والهاتف يُخزَّنان عندنا، ويُرسل إلى تيك توك
          بصمة SHA-256 فقط عند ربط Events API، والـIP يُخزَّن كبصمة دائمًا.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>مفاتيح المواقع ({sites?.length ?? 0})</CardTitle>
          <SiteForm accountId={account.id} />
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[720px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الموقع</th>
                <th className="px-4 py-2 font-medium">المفتاح</th>
                <th className="px-4 py-2 font-medium">النطاقات المسموحة</th>
                <th className="px-4 py-2 font-medium">أُنشئ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {(sites ?? []).map((site) => (
                <tr key={site.id}>
                  <td className="px-4 py-2">{site.name}</td>
                  <td className="px-4 py-2" dir="ltr">
                    <code className="rounded bg-[color:var(--color-surface-2)] px-1.5 py-0.5 text-[11px]">
                      {site.publicKey}
                    </code>
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]" dir="ltr">
                    {site.allowedOrigins.length > 0 ? site.allowedOrigins.join(', ') : 'بلا قيد نطاق (غير مستحسن)'}
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{when(site.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(sites ?? []).length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">
              لا مفاتيح بعد: أنشئ مفتاحًا أولًا، وبعده يستقبل المسار /track/&lt;key&gt; أحداث الموقع.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>الأحداث الواردة ({rows.length})</CardTitle>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <a
              href="/tracking"
              className={
                !matched
                  ? 'rounded-full bg-[color:var(--color-accent)] px-2.5 py-0.5 text-[10px] font-medium text-[color:var(--color-accent-ink)]'
                  : 'rounded-full px-2.5 py-0.5 text-[10px] text-[color:var(--color-muted)] hover:bg-[color:var(--color-surface-2)]'
              }
            >
              الكل
            </a>
            <a
              href="/tracking?matched=yes"
              className={
                matched === 'yes'
                  ? 'rounded-full bg-[color:var(--color-accent)] px-2.5 py-0.5 text-[10px] font-medium text-[color:var(--color-accent-ink)]'
                  : 'rounded-full px-2.5 py-0.5 text-[10px] text-[color:var(--color-muted)] hover:bg-[color:var(--color-surface-2)]'
              }
            >
              طابقت ({matchedCount})
            </a>
            <a
              href="/tracking?matched=no"
              className={
                matched === 'no'
                  ? 'rounded-full bg-[color:var(--color-accent)] px-2.5 py-0.5 text-[10px] font-medium text-[color:var(--color-accent-ink)]'
                  : 'rounded-full px-2.5 py-0.5 text-[10px] text-[color:var(--color-muted)] hover:bg-[color:var(--color-surface-2)]'
              }
            >
              لم تطابق ({rows.length - matchedCount})
            </a>
            <form action="/tracking" className="flex items-center gap-1">
              <input
                name="eventName"
                defaultValue={eventName}
                placeholder="اسم الحدث"
                className="w-28 rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1 text-[11px]"
              />
              {matched ? <input type="hidden" name="matched" value={matched} /> : null}
              <button type="submit" className="rounded-[8px] border border-[color:var(--color-line)] px-2 py-1 text-[11px]">
                تصفية
              </button>
            </form>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[1100px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الحدث</th>
                <th className="px-4 py-2 font-medium">وصل</th>
                <th className="px-4 py-2 font-medium">المصدر</th>
                <th className="px-4 py-2 font-medium">المعرّفات</th>
                <th className="px-4 py-2 font-medium">المطابقة</th>
                <th className="px-4 py-2 font-medium">الحملة</th>
                <th className="px-4 py-2 font-medium">الإرسال إلى تيك توك</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {rows.map((event) => {
                const forward = FORWARD[event.forwardStatus] ?? { label: statusLabel(event.forwardStatus), tone: 'neutral' as const };
                return (
                  <tr key={event.id}>
                    <td className="px-4 py-2">
                      <div className="font-medium">{event.eventName}</div>
                      <div className="text-[10px] text-[color:var(--color-muted)]" dir="ltr">
                        {event.url ?? '—'}
                      </div>
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{when(event.receivedAt)}</td>
                    <td className="px-4 py-2 text-[11px]">{event.source === 'server' ? 'سيرفر' : 'متصفح'}</td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {identifiersOf(event.identifiers)}
                    </td>
                    <td className="px-4 py-2 text-[11px]">
                      {isAttributed(event.matchNote) ? (
                        <>
                          <Badge tone="approved">طابقت</Badge>
                          <div className="mt-1 text-[10px] text-[color:var(--color-muted)]">
                            {MATCH_NOTE[event.matchNote ?? ''] ?? event.matchNote ?? ''}
                          </div>
                        </>
                      ) : (
                        <>
                          <Badge tone="pending">
                            {event.matchedContactKey ? 'رقم معروف بلا نسبة' : 'لم تطابق'}
                          </Badge>
                          <div className="mt-1 text-[10px] text-[color:var(--color-muted)]">
                            {MATCH_NOTE[event.matchNote ?? ''] ?? event.matchNote ?? ''}
                          </div>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]" dir="ltr">
                      {event.matchedCampaignId ?? '—'}
                    </td>
                    <td className="px-4 py-2 text-[11px]">
                      <Badge tone={forward.tone}>{forward.label}</Badge>
                      {event.forwardError ? (
                        <div className="mt-1 text-[10px] text-[color:var(--color-danger)]">{event.forwardError}</div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">
              لا أحداث في هذا التصفية. أرسل حدثًا إلى /track/&lt;key&gt; من نطاق مسموح ليظهر هنا.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

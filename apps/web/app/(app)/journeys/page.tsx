import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { JourneyForm } from '@/components/journey-form';
import { activeAccount, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

const TRIGGER_LABEL: Record<string, string> = {
  tracking_event: 'حدث تتبع',
  booking_created: 'حجز جديد',
  conversation_state: 'حالة المحادثة',
  inbound_message: 'رسالة واردة',
  no_reply: 'لا رد خلال ساعات',
};

const STATUS: Record<string, { label: string; tone: 'approved' | 'pending' | 'neutral' }> = {
  active: { label: 'نشطة', tone: 'approved' },
  paused: { label: 'موقوفة', tone: 'pending' },
  draft: { label: 'مسودة', tone: 'neutral' },
  archived: { label: 'مؤرشفة', tone: 'neutral' },
};

function triggerText(trigger: Record<string, unknown>): string {
  const kind = String(trigger.kind ?? '');
  if (kind === 'tracking_event') return `${TRIGGER_LABEL[kind]} — ${String(trigger.eventName ?? 'أي حدث')}`;
  if (kind === 'conversation_state') return `${TRIGGER_LABEL[kind]} — ${String(trigger.state ?? '')}`;
  if (kind === 'no_reply') return `${TRIGGER_LABEL[kind]} — ${String(trigger.hours ?? 24)} ساعة`;
  return TRIGGER_LABEL[kind] ?? kind;
}

export default async function JourneysPage() {
  const account = await activeAccount();
  const journeys = await api.journeys();

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">الرحلات</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          كل رحلة تبدأ من حدث حقيقي في هذا النظام: حدث تتبع، حجز، انتقال حالة محادثة، رسالة واردة، أو صمت العميل بعدد
          ساعات. خطوة الإرسال تمر على وحدة واتساب، فتُطبَّق الموافقة والقالب المعتمد ونافذة الـ24 ساعة هناك. رحلة واحدة
          نشطة لكل عميل، بقيد في قاعدة البيانات.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>رحلات ({journeys?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الرحلة</th>
                <th className="px-4 py-2 font-medium">المُشغِّل</th>
                <th className="px-4 py-2 font-medium">الخطوات</th>
                <th className="px-4 py-2 font-medium">نشطة الآن</th>
                <th className="px-4 py-2 font-medium">إجمالي الدخول</th>
                <th className="px-4 py-2 font-medium">سقف الدورة</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {(journeys ?? []).map((journey) => {
                const status = STATUS[journey.status] ?? { label: journey.status, tone: 'neutral' as const };
                return (
                  <tr key={journey.id}>
                    <td className="px-4 py-2">
                      <a href={`/journeys/${journey.id}`} className="hover:text-[color:var(--color-accent)]">
                        {journey.name}
                      </a>
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{triggerText(journey.trigger)}</td>
                    <td className="tabular px-4 py-2">{journey.stepCount}</td>
                    <td className="tabular px-4 py-2">{journey.activeRuns}</td>
                    <td className="tabular px-4 py-2">{journey.totalRuns}</td>
                    <td className="tabular px-4 py-2">{journey.sendCapPerTick}</td>
                    <td className="px-4 py-2">
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {(journeys ?? []).length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا رحلات بعد. أنشئ أول رحلة من النموذج أدناه.</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>رحلة جديدة</CardTitle>
        </CardHeader>
        <CardContent>
          <JourneyForm accountId={account.id} />
        </CardContent>
      </Card>
    </div>
  );
}

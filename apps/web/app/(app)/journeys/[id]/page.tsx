import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { JourneyForm } from '@/components/journey-form';
import { JourneyControls } from '@/components/journey-controls';
import { activeAccount, api } from '@/lib/api';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

const STEP_LABEL: Record<string, string> = {
  send_template: 'إرسال قالب',
  wait: 'انتظار',
  branch: 'تفريع',
  end: 'نهاية',
};

const RUN_STATUS: Record<string, { label: string; tone: 'approved' | 'pending' | 'rejected' | 'neutral' }> = {
  active: { label: 'نشطة', tone: 'approved' },
  completed: { label: 'اكتملت', tone: 'neutral' },
  exited: { label: 'خرجت', tone: 'pending' },
  failed: { label: 'فشلت', tone: 'rejected' },
};

function when(value: string | null): string {
  return value ? value.replace('T', ' ').slice(0, 16) : '—';
}

export default async function JourneyPage({ params }: { params: Promise<{ id: string }> }) {
  const account = await activeAccount();
  const { id } = await params;
  const journey = await api.journey(id);
  if (!journey) {
    return (
      <Card>
        <CardContent>
          <p className="text-[12px] text-[color:var(--color-muted)]">الرحلة غير موجودة.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold">{journey.name}</h1>
          <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
            {String(journey.trigger.kind ?? '')} · سقف {journey.sendCapPerTick} إرسال في الدورة · أُنشئت{' '}
            {when(journey.createdAt)}
          </p>
        </div>
        <JourneyControls accountId={account.id} journeyId={journey.id} status={journey.status} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>الخطوات ({journey.steps.length})</CardTitle>
          <JourneyForm
            accountId={account.id}
            journey={{
              id: journey.id,
              name: journey.name,
              trigger: journey.trigger,
              sendCapPerTick: journey.sendCapPerTick,
              steps: journey.steps.map((step) => ({ kind: step.kind, config: step.config })),
            }}
          />
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">#</th>
                <th className="px-4 py-2 font-medium">النوع</th>
                <th className="px-4 py-2 font-medium">الإعداد</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {journey.steps.map((step) => (
                <tr key={step.id}>
                  <td className="tabular px-4 py-2">{step.position + 1}</td>
                  <td className="px-4 py-2">{STEP_LABEL[step.kind] ?? 'غير معروف'}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]" dir="ltr">
                    {JSON.stringify(step.config)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>سجل الدخول ({journey.runs.length})</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            ماذا وصل كل عميل ومتى، ومن رفض الموصل ولماذا
          </span>
        </CardHeader>
        <CardContent className="p-0">
          {journey.runs.length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">
              لا أحد دخل هذه الرحلة بعد. شغّل دورة بعد أن يقع الحدث الذي اخترته.
            </p>
          ) : (
            <ul className="divide-y divide-[color:var(--color-line)]">
              {journey.runs.map((run) => {
                const status = RUN_STATUS[run.status] ?? { label: run.status, tone: 'neutral' as const };
                return (
                  <li key={run.id} className="px-4 py-3 text-[12px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium" dir="ltr">
                        {run.contactKey}
                      </span>
                      <Badge tone={status.tone}>{status.label}</Badge>
                      <span className="text-[11px] text-[color:var(--color-muted)]">
                        دخل {when(run.enteredAt)}
                        {run.exitedAt ? ` · خرج ${when(run.exitedAt)}` : ''}
                        {run.exitReason ? ` · ${run.exitReason}` : ''}
                      </span>
                    </div>
                    {run.log.length > 0 ? (
                      <ul className="mt-1 list-disc pr-4 text-[11px] text-[color:var(--color-muted)]">
                        {run.log.map((entry, index) => (
                          <li key={index}>
                            خطوة {entry.position + 1} · {STEP_LABEL[entry.kind] ?? entry.kind} · {statusLabel(entry.status)} ·{' '}
                            {when(entry.at)}
                            {entry.detail && Object.keys(entry.detail).length > 0 ? (
                              <span dir="ltr"> · {JSON.stringify(entry.detail)}</span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

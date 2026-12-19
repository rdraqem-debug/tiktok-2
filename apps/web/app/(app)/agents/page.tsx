import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { activeAccount, api } from '@/lib/api';
import { AgentRunButton } from './run-button';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

/**
 * The staff page: who works here, when they work, and what their last run did.
 * Every number comes from agent_runs, and the provider table comes from the
 * gateway itself, so a missing key is visible here instead of only in a log.
 */
export default async function AgentsPage() {
  const account = await activeAccount();
  const agents = (await api.agents()) ?? [];
  const models = await api.agentModels();

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>الموظفون ({agents.length})</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            جدولة 24 ساعة على الـworker — لا أحد يضغط زرًا
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الموظف</th>
                <th className="px-4 py-2 font-medium">الدور</th>
                <th className="px-4 py-2 font-medium">الجدول</th>
                <th className="px-4 py-2 font-medium">الأدوات</th>
                <th className="px-4 py-2 font-medium">آخر جولة</th>
                <th className="px-4 py-2 font-medium">تكلفة اليوم</th>
                <th className="px-4 py-2 font-medium">تشغيل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {agents.map((agent) => (
                <tr key={agent.id}>
                  <td className="px-4 py-2">
                    <div className="font-medium">{agent.name}</div>
                    <div className="tabular text-[11px] text-[color:var(--color-muted)]">{agent.id}</div>
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{agent.role}</td>
                  <td className="tabular px-4 py-2 text-[11px]">
                    {agent.schedule ? `${agent.schedule.pattern} · ${agent.schedule.timezone}` : 'يدوي فقط'}
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {agent.allowedTools.length} أداة
                  </td>
                  <td className="px-4 py-2">
                    {agent.lastRun ? (
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={
                              agent.lastRun.status === 'succeeded'
                                ? 'rounded-full bg-[color:var(--color-accent)]/15 px-2 py-0.5 text-[10px]'
                                : 'rounded-full bg-[color:var(--color-line)] px-2 py-0.5 text-[10px]'
                            }
                          >
                            {statusLabel(agent.lastRun.status)}
                          </span>
                          <span className="tabular text-[11px] text-[color:var(--color-muted)]">
                            {new Date(agent.lastRun.startedAt).toISOString().replace('T', ' ').slice(0, 16)}
                          </span>
                        </div>
                        <p className="mt-1 max-w-[420px] whitespace-pre-line text-[11px] leading-5">
                          {agent.lastRun.output ?? '—'}
                        </p>
                      </div>
                    ) : (
                      <span className="text-[11px] text-[color:var(--color-muted)]">لم تُشغّل بعد</span>
                    )}
                  </td>
                  <td className="tabular px-4 py-2 text-[11px]">
                    ${agent.spentTodayUsd.toFixed(4)}
                  </td>
                  <td className="px-4 py-2">
                    <AgentRunButton accountId={account.id} employeeId={agent.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>بوابة النماذج</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            الترتيب: {models?.routing.join(' → ') ?? '—'} · سقف الإنفاق اليومي: $
            {models?.budgetUsdPerDay ?? 0}
            {models && !models.paidInferenceEnabled ? ' (المدفوع مقفول)' : ''}
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">المزوّد</th>
                <th className="px-4 py-2 font-medium">المفتاح</th>
                <th className="px-4 py-2 font-medium">موديل fast</th>
                <th className="px-4 py-2 font-medium">موديل balanced</th>
                <th className="px-4 py-2 font-medium">مدفوع</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {(models?.providers ?? []).map((provider) => (
                <tr key={provider.id}>
                  <td className="px-4 py-2">{provider.label}</td>
                  <td className="px-4 py-2 text-[11px]">
                    {provider.configured ? (
                      <span className="text-[color:var(--color-accent)]">مضبوط</span>
                    ) : (
                      <span className="text-[color:var(--color-muted)]">ناقص</span>
                    )}
                  </td>
                  <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {provider.models.fast ?? '—'}
                  </td>
                  <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {provider.models.balanced ?? '—'}
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {provider.paid ? 'نعم' : 'لا'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {models && models.missingKeys.length > 0 ? (
            <p className="px-4 py-3 text-[11px] text-[color:var(--color-muted)]">
              مفاتيح ناقصة: {models.missingKeys.map((entry) => entry.variable).join(', ')}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

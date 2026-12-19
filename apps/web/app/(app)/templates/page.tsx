import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, { label: string; tone: 'approved' | 'pending' | 'neutral' | 'rejected' }> = {
  draft: { label: 'مسودة', tone: 'neutral' },
  pending_approval: { label: 'بانتظار الموافقة', tone: 'pending' },
  approved: { label: 'معتمد', tone: 'approved' },
  rejected: { label: 'مرفوض', tone: 'rejected' },
  archived: { label: 'مؤرشف', tone: 'neutral' },
};

const CHANNEL: Record<string, string> = { whatsapp: 'واتساب', email: 'بريد', sms: 'SMS' };

export default async function TemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ channel?: string; status?: string }>;
}) {
  const filters = await searchParams;
  const templates = await api.templates({ channel: filters.channel, status: filters.status });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">مكتبة القوالب</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          مكتبة واحدة لثلاث قنوات. قوالب البريد والـSMS تُكتب هنا وتُعتمد من شخص ثانٍ، وتعديل المعتمد يُنشئ إصداراً جديداً
          كمسودة. قالب واتساب يُكتب عند ميتا: نصه للقراءة فقط هنا، وحالته هي حالة ميتا، والاعتماد يُقرأ منها وقت الإرسال.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <a href="/templates" className="rounded-[6px] border border-[color:var(--color-line)] px-2 py-1">
          الكل
        </a>
        {(['whatsapp', 'email', 'sms'] as const).map((channel) => (
          <a
            key={channel}
            href={`/templates?channel=${channel}`}
            className="rounded-[6px] border border-[color:var(--color-line)] px-2 py-1"
          >
            {CHANNEL[channel]}
          </a>
        ))}
        {(['draft', 'pending_approval', 'approved'] as const).map((status) => (
          <a
            key={status}
            href={`/templates?status=${status}`}
            className="rounded-[6px] border border-[color:var(--color-line)] px-2 py-1"
          >
            {STATUS[status]?.label ?? status}
          </a>
        ))}
        <a href="/templates/new" className="ms-auto rounded-[6px] bg-[color:var(--color-accent)] px-2 py-1 text-[color:var(--color-accent-ink)]">
          قالب جديد
        </a>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>القوالب ({templates?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[820px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">القالب</th>
                <th className="px-4 py-2 font-medium">القناة</th>
                <th className="px-4 py-2 font-medium">المعرّف</th>
                <th className="px-4 py-2 font-medium">الإصدار</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium">اعتمده</th>
                <th className="px-4 py-2 font-medium">آخر تغيير</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {(templates ?? []).map((template) => {
                const status = STATUS[template.status] ?? { label: template.status, tone: 'neutral' as const };
                return (
                  <tr key={template.id}>
                    <td className="px-4 py-2">
                      <a href={`/templates/${template.id}`} className="hover:text-[color:var(--color-accent)]">
                        {template.nameAr}
                      </a>
                    </td>
                    <td className="px-4 py-2 text-[11px]">{CHANNEL[template.channel] ?? template.channel}</td>
                    <td className="px-4 py-2 text-[11px]" dir="ltr">
                      {template.slug}
                    </td>
                    <td className="px-4 py-2 text-[11px]" dir="ltr">
                      v{template.version}
                    </td>
                    <td className="px-4 py-2">
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </td>
                    <td className="px-4 py-2 text-[11px]">{template.approvedBy ?? '—'}</td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {template.updatedAt.replace('T', ' ').slice(0, 16)}
                    </td>
                  </tr>
                );
              })}
              {(templates ?? []).length === 0 ? (
                <tr>
                  <td className="px-4 py-3 text-[12px] text-[color:var(--color-muted)]" colSpan={7}>
                    لا قوالب بعد. «قالب جديد» ينشئ أول واحد.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

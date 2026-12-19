import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FormPublish } from '@/components/form-publish';
import { api, activeAccount } from '@/lib/api';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

const OUTCOME: Record<string, { label: string; tone: 'approved' | 'pending' | 'rejected' | 'neutral' }> = {
  accepted: { label: 'مقبول', tone: 'approved' },
  rejected_honeypot: { label: 'مرفوض: مصيدة', tone: 'rejected' },
  rejected_too_fast: { label: 'مرفوض: سريع جدًا', tone: 'rejected' },
  rejected_rate: { label: 'مرفوض: حدّ المعدّل', tone: 'rejected' },
  rejected_invalid: { label: 'مرفوض: غير صالح', tone: 'rejected' },
  rejected_duplicate: { label: 'مرفوض: مكرر', tone: 'rejected' },
};

export default async function FormDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const account = await activeAccount();
  const { id } = await params;
  const form = await api.form(id);
  if (!form) return <p className="text-[12px]">النموذج غير موجود.</p>;
  const submissions = (await api.formSubmissions(id)) ?? [];
  const stats = form.stats;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-base font-semibold">{form.name}</h1>
        {form.status === 'live' ? <Badge tone="approved">مباشر</Badge> : <Badge tone="neutral">{statusLabel(form.status)}</Badge>}
        <span className="text-[11px] text-[color:var(--color-muted)]">
          إرسال {stats?.total ?? 0} · موافق {stats?.consented ?? 0} · بلا موافقة {stats?.noConsent ?? 0} · مرفوض {stats?.rejected ?? 0}
        </span>
        <a href="/forms" className="ms-auto text-[11px] text-[color:var(--color-muted)]">رجوع</a>
      </div>

      <Card>
        <CardHeader><CardTitle>الإرسال</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-2 text-[12px]">
          <FormPublish account={account.id} formId={form.id} status={form.status} publicKey={form.publicKey} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>نص الموافقة كما يُعرض</CardTitle></CardHeader>
        <CardContent className="text-[12px]">
          <p className="rounded-[6px] border border-[color:var(--color-line)] px-3 py-2">{form.consentText}</p>
          <p className="mt-2 text-[11px] text-[color:var(--color-muted)]">
            القنوات: {(form.consentChannels as string[]).join(' · ')} — يُحفظ النص مع كل موافقة، فتعديله لاحقًا لا يعيد كتابة
            تاريخ الصفوف القديمة.
          </p>
        </CardContent>
      </Card>

      {stats && stats.topReasons.length > 0 ? (
        <Card>
          <CardHeader><CardTitle>أسباب الرفض</CardTitle></CardHeader>
          <CardContent className="text-[12px]">
            <ul className="flex flex-col gap-1">
              {stats.topReasons.map((reason) => (
                <li key={reason.reason} className="flex justify-between"><span>{reason.reason}</span><span className="tabular">{reason.count}</span></li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader><CardTitle>الإرسالات ({submissions.length})</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {submissions.length === 0 ? (
            <p className="px-4 py-3 text-[12px] text-[color:var(--color-muted)]">لا إرسالات بعد.</p>
          ) : (
            <table className="w-full min-w-[860px] text-right text-[12px]">
              <thead className="text-[11px] text-[color:var(--color-muted)]">
                <tr className="border-b border-[color:var(--color-line)]">
                  <th className="px-4 py-2 font-medium">الوقت</th>
                  <th className="px-4 py-2 font-medium">النتيجة</th>
                  <th className="px-4 py-2 font-medium">الموافقة</th>
                  <th className="px-4 py-2 font-medium">جهة الاتصال</th>
                  <th className="px-4 py-2 font-medium">السبب</th>
                </tr>
              </thead>
              <tbody>
                {submissions.map((submission) => {
                  const outcome = OUTCOME[submission.outcome] ?? { label: submission.outcome, tone: 'neutral' as const };
                  return (
                    <tr key={submission.id} className="border-b border-[color:var(--color-line)] last:border-0">
                      <td className="px-4 py-2 text-[11px]">{new Date(submission.at).toLocaleString('ar')}</td>
                      <td className="px-4 py-2"><Badge tone={outcome.tone}>{outcome.label}</Badge></td>
                      <td className="px-4 py-2 text-[11px]">{submission.consentGiven ? 'موافق' : 'بلا موافقة'}</td>
                      <td className="px-4 py-2 text-[11px]">{submission.contactKey ?? '—'}</td>
                      <td className="px-4 py-2 text-[10px] text-[color:var(--color-muted)]">{submission.reason ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

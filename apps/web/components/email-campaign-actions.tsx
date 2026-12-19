'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { RefusalBlock } from '@/components/refusal-block';
import { describeRefusal, type RefusalView } from '@/lib/refusals';

export function EmailCampaignActions({
  accountId,
  campaignId,
  status,
  channel = 'email',
}: {
  accountId: string;
  campaignId: string;
  status: string;
  channel?: 'email' | 'sms';
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<RefusalView | null>(null);

  const call = async (label: string, action: 'send' | 'cancel', body: Record<string, unknown>) => {
    setBusy(label);
    setError(null);
    setMessage(null);
    setRefusal(null);
    try {
      const response = await fetch(`/api/accounts/${accountId}/${channel}/campaigns/${campaignId}/${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        const errorBody = payload as
          | { error?: { message?: string; details?: { reason?: string } | Array<{ message?: string }> } }
          | null;
        const details = errorBody?.error?.details;
        const reason = details && !Array.isArray(details) ? details.reason : undefined;
        setRefusal(describeRefusal(reason ?? errorBody?.error?.message, errorBody?.error?.message ?? `HTTP ${response.status}`));
        return;
      }
      // A 200 with ok:false is a refusal, not a send of zero. It never prints as
      // a count line: the reason and the fix belong where the button is.
      if (payload?.ok === false) {
        setRefusal(describeRefusal(String(payload?.reason ?? 'refused'), payload?.note ? String(payload.note) : null));
        return;
      }
      if (action === 'send' && payload?.dryRun) {
        setMessage(`معاينة بلا إرسال: ${payload?.remaining ?? 0} مستلم. لم يُكتب صف ولم يُرسل شيء.`);
      } else if (action === 'send') {
        setMessage(
          `أُرسل ${payload?.sent ?? 0} · رُفض ${payload?.skipped ?? 0} · فشل ${payload?.failed ?? 0} · بقي ${payload?.remaining ?? 0}`,
        );
      } else {
        setMessage('أُلغيت الحملة.');
      }
      router.refresh();
    } catch {
      setError('تعذّر الوصول إلى الخادم');
    } finally {
      setBusy(null);
    }
  };

  const finished = status === 'sent' || status === 'cancelled';
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="button" variant="outline" disabled={busy !== null || finished} onClick={() => void call('dry', 'send', { dryRun: true, limit: 100 })}>
          {busy === 'dry' ? 'جارٍ المعاينة…' : 'إرسال تجريبي (بلا إرسال)'}
        </Button>
        <Button size="sm" type="button" disabled={busy !== null || finished} onClick={() => void call('send', 'send', { limit: 100 })}>
          {busy === 'send' ? 'جارٍ الإرسال…' : 'أرسل الآن'}
        </Button>
        <Button size="sm" type="button" variant="outline" disabled={busy !== null || finished} onClick={() => void call('cancel', 'cancel', {})}>
          {busy === 'cancel' ? 'جارٍ الإلغاء…' : 'إلغاء'}
        </Button>
      </div>
      {message ? <p className="text-[11px] text-[color:var(--color-ok)]">{message}</p> : null}
      {refusal ? <RefusalBlock refusal={refusal} /> : null}
      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}
    </div>
  );
}

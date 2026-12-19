'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { RefusalBlock } from '@/components/refusal-block';
import { describeRefusal, type RefusalView } from '@/lib/refusals';

/** Send, or show exactly what would be sent. Nothing here bypasses the connector. */
export function CampaignSend({ accountId, campaignId, status }: { accountId: string; campaignId: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<RefusalView | null>(null);
  const [previews, setPreviews] = useState<Array<{ contactKey: string; name: string | null; body: string | null }> | null>(null);

  const call = async (label: string, body: Record<string, unknown>, action: 'send' | 'cancel' = 'send') => {
    setBusy(label);
    setError(null);
    setMessage(null);
    setPreviews(null);
    setRefusal(null);
    try {
      const response = await fetch(`/api/accounts/${accountId}/messages/campaigns/${campaignId}/${action}`, {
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
      const result = payload as
        | {
            sent?: number;
            failed?: number;
            skipped?: number;
            remaining?: number;
            reason?: string;
            dryRun?: boolean;
            previews?: Array<{ contactKey: string; name: string | null; body: string | null }>;
          }
        | null;
      if ((result as { ok?: boolean } | null)?.ok === false || result?.reason) {
        setRefusal(describeRefusal(result?.reason ?? 'refused', (result as { note?: string } | null)?.note ?? null));
      } else if (result?.dryRun) {
        setPreviews(result.previews ?? []);
        setMessage(`معاينة بلا إرسال: ${result.previews?.length ?? 0} مستلم. لم يُكتب أي صف ولم يُرسل شيء.`);
      } else {
        setMessage(`أُرسل ${result?.sent ?? 0} · فشل ${result?.failed ?? 0} · بقي ${result?.remaining ?? 0}`);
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
        <Button
          size="sm"
          variant="outline"
          disabled={busy !== null || finished}
          onClick={() => void call('dry', { dryRun: true, limit: 100 })}
        >
          {busy === 'dry' ? 'جارٍ المعاينة…' : 'إرسال تجريبي (بلا إرسال)'}
        </Button>
        <Button size="sm" disabled={busy !== null || finished} onClick={() => void call('send', { limit: 100 })}>
          {busy === 'send' ? 'جارٍ الإرسال…' : 'أرسل الآن'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy !== null || finished}
          onClick={() => void call('cancel', {}, 'cancel')}
        >
          إلغاء
        </Button>
      </div>
      {message ? <p className="text-[11px] text-[color:var(--color-ok)]">{message}</p> : null}
      {refusal ? <RefusalBlock refusal={refusal} /> : null}
      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}
      {previews ? (
        <div className="overflow-x-auto rounded-[8px] border border-[color:var(--color-line)]">
          <table className="w-full text-right text-[11px]">
            <thead className="bg-[color:var(--color-surface-2)] text-[color:var(--color-muted)]">
              <tr>
                <th className="px-3 py-1.5 font-normal">المستلم</th>
                <th className="px-3 py-1.5 font-normal">الاسم</th>
                <th className="px-3 py-1.5 font-normal">النص كما سيصل</th>
              </tr>
            </thead>
            <tbody>
              {previews.length === 0 ? (
                <tr>
                  <td className="px-3 py-2 text-[color:var(--color-muted)]" colSpan={3}>
                    الجمهور فارغ بهذا الفلتر: لا أحد سيستلم.
                  </td>
                </tr>
              ) : (
                previews.map((preview) => (
                  <tr key={preview.contactKey} className="border-t border-[color:var(--color-line)]">
                    <td className="px-3 py-1.5" dir="ltr">
                      {preview.contactKey}
                    </td>
                    <td className="px-3 py-1.5">{preview.name ?? '—'}</td>
                    <td className="px-3 py-1.5">{preview.body ?? '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

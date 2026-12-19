'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** Submit, approve, reject. The API owns the rule; this screen reports it. */
export function TemplateActions({
  accountId,
  templateId,
  status,
  createdBy,
  approvedBy,
}: {
  accountId: string;
  templateId: string;
  status: string;
  createdBy: string;
  approvedBy: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const call = async (label: string, action: string, body: Record<string, unknown> = {}) => {
    setBusy(label);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/accounts/${accountId}/templates/${templateId}/${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        const errorBody = payload as { error?: { message?: string } } | null;
        setError(errorBody?.error?.message ?? `HTTP ${response.status}`);
        return;
      }
      if (action === 'approve') {
        setMessage(
          payload?.selfApproved === true
            ? 'اعتُمد. هذا اعتماد المالك لقالبه: الشخص نفسه على طرفي الطلب، ومسجَّل كذلك في سجل التغييرات.'
            : 'اعتُمد القالب.',
        );
      } else if (action === 'submit') {
        setMessage('أُرسل للموافقة.');
      } else {
        setMessage('رُفض القالب مع السبب.');
      }
      router.refresh();
    } catch {
      setError('تعذّر الوصول إلى الخادم');
    } finally {
      setBusy(null);
    }
  };

  const selfApproved = approvedBy !== null && approvedBy === createdBy;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {status === 'draft' || status === 'rejected' ? (
          <Button size="sm" type="button" disabled={busy !== null} onClick={() => void call('submit', 'submit')}>
            {busy === 'submit' ? 'جارٍ الإرسال…' : 'أرسل للموافقة'}
          </Button>
        ) : null}
        {status === 'pending_approval' ? (
          <>
            <Button size="sm" type="button" disabled={busy !== null} onClick={() => void call('approve', 'approve')}>
              {busy === 'approve' ? 'جارٍ الاعتماد…' : 'اعتمد'}
            </Button>
            <input
              className="rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1 text-[11px]"
              placeholder="سبب الرفض"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <Button
              size="sm"
              type="button"
              variant="outline"
              disabled={busy !== null || reason.trim().length < 2}
              onClick={() => void call('reject', 'reject', { reason })}
            >
              {busy === 'reject' ? 'جارٍ الرفض…' : 'ارفض'}
            </Button>
          </>
        ) : null}
      </div>
      {selfApproved ? (
        <p className="text-[11px] text-[color:var(--color-muted)]">
          اعتماد المالك لقالبه: كتبه واعتمده الشخص نفسه، وهو مسموح للمالك وحده ومُسجَّل في سجل التغييرات.
        </p>
      ) : null}
      {message ? <p className="text-[11px] text-[color:var(--color-ok)]">{message}</p> : null}
      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}
    </div>
  );
}

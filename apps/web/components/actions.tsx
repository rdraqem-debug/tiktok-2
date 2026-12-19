'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** One small client island for every write: it calls the API, then re-renders the page. */
export function ActionButton({
  label,
  path,
  method = 'POST',
  body,
  variant = 'default',
  confirmText,
}: {
  label: string;
  path: string;
  method?: 'POST' | 'GET';
  body?: Record<string, unknown>;
  variant?: 'default' | 'outline' | 'ghost';
  confirmText?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        variant={variant}
        size="sm"
        disabled={busy}
        onClick={async () => {
          if (confirmText && !window.confirm(confirmText)) return;
          setBusy(true);
          setError(null);
          try {
            // A body-less action must not claim to send JSON: the API's parser
            // rejects an empty body with that content type.
            const response = await fetch(`/api${path}`, {
              method,
              ...(body
                ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
                : {}),
            });
            if (!response.ok) {
              const payload = (await response.json().catch(() => null)) as
                | { error?: { message?: string } }
                | null;
              setError(payload?.error?.message ?? `HTTP ${response.status}`);
            } else {
              router.refresh();
            }
          } catch {
            setError('network error');
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? '...' : label}
      </Button>
      {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
    </span>
  );
}

export function DepositForm({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [amount, setAmount] = useState('15000');
  const [reference, setReference] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setMessage(null);
        const response = await fetch(`/api/accounts/${accountId}/wallet/deposits`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            amount: Number(amount),
            method: 'bank_transfer',
            reference: reference || undefined,
            reason: 'شحن رصيد من لوحة الرصيد',
          }),
        });
        setBusy(false);
        if (response.ok) {
          setMessage('تم إنشاء طلب شحن في قائمة الموافقات');
          router.refresh();
        } else {
          const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
          setMessage(payload?.error?.message ?? 'فشل إنشاء الطلب');
        }
      }}
    >
      <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
        المبلغ (ر.س)
        <input
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          inputMode="numeric"
          className="tabular h-9 w-32 rounded-[10px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-3 text-[13px] text-[color:var(--color-ink)]"
        />
      </label>
      <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
        مرجع التحويل
        <input
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          placeholder="TRF-0000"
          className="tabular h-9 w-40 rounded-[10px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-3 text-[13px] text-[color:var(--color-ink)]"
        />
      </label>
      <Button type="submit" size="sm" disabled={busy}>
        {busy ? '...' : 'طلب شحن'}
      </Button>
      {message ? <span className="text-[11px] text-[color:var(--color-muted)]">{message}</span> : null}
    </form>
  );
}

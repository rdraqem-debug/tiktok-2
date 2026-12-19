'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAccountId } from '@/components/account-provider';

/** Requests a new daily budget for one campaign. It creates a change request, never a live edit. */
export function BudgetChange({ campaignId, current }: { campaignId: string; current: number }) {
  const router = useRouter();
  const accountId = useAccountId();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(current || ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        تعديل الميزانية
      </Button>
    );
  }

  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={async (event) => {
        event.preventDefault();
        const value = Number(amount);
        if (!Number.isFinite(value) || value <= 0) {
          setError('أدخل مبلغًا أكبر من صفر');
          return;
        }
        setBusy(true);
        setError(null);
        try {
          const response = await fetch(`/api/accounts/${accountId}/campaigns/${campaignId}/budget`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ amount: value, reason: `تعديل ميزانية الحملة إلى ${value}` }),
          });
          if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
            setError(payload?.error?.message ?? 'فشل إنشاء الطلب');
            return;
          }
          setOpen(false);
          router.refresh();
        } catch {
          setError('تعذر الوصول إلى الخادم');
        } finally {
          setBusy(false);
        }
      }}
    >
      <input
        className="h-8 w-24 rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 text-[12px]"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        inputMode="decimal"
        aria-label="الميزانية الجديدة"
      />
      <div className="flex gap-1">
        <Button size="sm" disabled={busy} type="submit">
          {busy ? '...' : 'طلب'}
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)}>
          إلغاء
        </Button>
      </div>
      {error ? <span className="text-[10px] text-[color:var(--color-danger,#f87171)]">{error}</span> : null}
    </form>
  );
}

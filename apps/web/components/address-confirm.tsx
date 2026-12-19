'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** Resend the confirmation link, and say plainly why it refused when it does. */
export function AddressConfirm({ account, address, verified }: { account: string; address: string; verified: boolean }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function request() {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch(`/api/accounts/${account}/addresses/email/confirm-request`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ address }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; code?: string; reason?: string; note?: string; link?: string }
        | { error?: { message?: string } }
        | null;
      const body = payload as { ok?: boolean; reason?: string; note?: string; link?: string } | null;
      if (!response.ok) {
        const error = payload as { error?: { message?: string } } | null;
        setResult({ ok: false, message: error?.error?.message ?? 'تعذّر الطلب' });
        return;
      }
      if (body?.ok === false) {
        setResult({ ok: false, message: body.reason ?? 'تعذّر الطلب' });
        return;
      }
      setResult({ ok: true, message: body?.note ?? 'أُرسل رابط التأكيد إلى العنوان.' });
    } catch {
      setResult({ ok: false, message: 'تعذّر الوصول للخادم' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Button size="sm" variant="outline" type="button" disabled={busy || verified} onClick={() => void request()}>
        {verified ? 'موثّق' : busy ? 'جارٍ الطلب…' : 'أرسل رابط تأكيد'}
      </Button>
      {result ? (
        <span className={`text-[10px] ${result.ok ? 'text-[color:var(--color-muted)]' : 'text-[color:var(--color-danger)]'}`}>
          {result.message}
        </span>
      ) : null}
    </div>
  );
}

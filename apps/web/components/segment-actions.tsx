'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** Compute writes the member list and stamps it. It is the only thing that makes a segment sendable. */
export function SegmentActions({ account, segmentId }: { account: string; segmentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function compute() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/accounts/${account}/segments/${segmentId}/compute`, { method: 'POST' });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string; members?: number; error_detail?: { message?: string } }
        | { error?: { message?: string } }
        | null;
      if (!response.ok) {
        const message =
          (payload as { error?: { message?: string } } | null)?.error?.message ?? 'تعذّر حساب الشريحة';
        setError(message);
        return;
      }
      const result = payload as { ok?: boolean; error?: string; members?: number };
      if (result?.ok === false) {
        setError(result.error ?? 'تعذّر حساب الشريحة');
        return;
      }
      router.refresh();
    } catch {
      setError('تعذّر الوصول للخادم');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void compute()}>
        {busy ? 'جارٍ الحساب…' : 'احسب الأعضاء'}
      </Button>
      {error ? <span className="max-w-[280px] text-[10px] text-[color:var(--color-danger)]">{error}</span> : null}
    </div>
  );
}

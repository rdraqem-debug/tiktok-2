'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Archive or restore one row.
 *
 * Archive hides it from the working list without deleting it: the coupon ledger
 * is append-only, so nothing it points at can be removed anyway. The API writes
 * the audit row, so who archived what and when is recorded either way.
 */
export function ArchiveButton({
  path,
  archived,
}: {
  /** Account-scoped resource path, e.g. /api/accounts/acct/audiences/aud_1 */
  path: string;
  archived: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${path}/archive`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ archived: !archived }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(payload?.error?.message ?? 'تعذّر التغيير');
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
    <div className="flex flex-col gap-1">
      <Button size="sm" variant={archived ? 'outline' : 'ghost'} disabled={busy} onClick={() => void toggle()}>
        {archived ? 'استعادة' : 'أرشفة'}
      </Button>
      {error ? <span className="text-[10px] text-[color:var(--color-danger)]">{error}</span> : null}
    </div>
  );
}

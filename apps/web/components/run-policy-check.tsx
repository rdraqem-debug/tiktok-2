'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/** Runs the policy gate for one creative and refreshes the server-rendered table. */
export function RunPolicyCheck({ adId, accountId }: { adId: string; accountId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        className="rounded-[8px] border border-[color:var(--color-line)] px-2 py-1 text-[11px] text-[color:var(--color-muted)] hover:text-[color:var(--color-ink)] disabled:opacity-50"
        onClick={async () => {
          setBusy(true);
          setMessage(null);
          try {
            const response = await fetch(`/api/accounts/${accountId}/creatives/${adId}/policy-check`, { method: 'POST' });
            if (response.ok) {
              setMessage('تم الفحص');
              router.refresh();
            } else {
              setMessage('فشل الفحص');
            }
          } catch {
            setMessage('تعذر الوصول للخادم');
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? '...' : 'افحص'}
      </button>
      {message ? <span className="text-[10px] text-[color:var(--color-muted)]">{message}</span> : null}
    </span>
  );
}

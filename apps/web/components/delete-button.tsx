'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/** Delete a draft row. The API refuses to delete anything that is already live on TikTok. */
export function DeleteButton({
  path,
  label = 'حذف',
  confirmText,
  redirectTo,
}: {
  path: string;
  label?: string;
  confirmText: string;
  redirectTo?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={busy}
        className="rounded-[8px] border border-[color:var(--color-line)] px-2 py-1 text-[11px] text-[color:var(--color-danger)] hover:border-[color:var(--color-danger)] disabled:opacity-50"
        onClick={async () => {
          if (!window.confirm(confirmText)) return;
          setBusy(true);
          setError(null);
          try {
            const response = await fetch(`/api${path}`, { method: 'DELETE' });
            if (!response.ok) {
              const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
              setError(payload?.error?.message ?? `HTTP ${response.status}`);
              return;
            }
            if (redirectTo) router.push(redirectTo);
            else router.refresh();
          } catch {
            setError('تعذّر الوصول للخادم');
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? '...' : label}
      </button>
      {error ? <span className="text-[10px] text-[color:var(--color-danger)]">{error}</span> : null}
    </span>
  );
}

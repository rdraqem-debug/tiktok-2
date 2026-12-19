'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/**
 * Copy a campaign, an ad group or an ad. The copy is a new draft, so the button
 * says so and then takes the buyer to it (a campaign) or refreshes in place.
 */
export function DuplicateButton({
  path,
  label = 'تكرار',
  confirmText,
  redirectTo,
  variant = 'outline',
}: {
  path: string;
  label?: string;
  confirmText: string;
  redirectTo?: 'newCampaign';
  variant?: 'outline' | 'ghost';
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={busy}
        className={
          variant === 'ghost'
            ? 'rounded-[8px] px-2 py-1 text-[11px] text-[color:var(--color-accent)] hover:underline disabled:opacity-50'
            : 'rounded-[8px] border border-[color:var(--color-line)] px-2 py-1 text-[11px] text-[color:var(--color-ink)] hover:border-[color:var(--color-accent)] disabled:opacity-50'
        }
        onClick={async () => {
          if (!window.confirm(confirmText)) return;
          setBusy(true);
          setError(null);
          try {
            const response = await fetch(`/api${path}`, { method: 'POST' });
            const payload = (await response.json().catch(() => null)) as
              | { id?: string; error?: { message?: string } }
              | null;
            if (!response.ok) {
              setError(payload?.error?.message ?? `HTTP ${response.status}`);
              return;
            }
            if (redirectTo === 'newCampaign' && payload?.id) router.push(`/campaigns/${payload.id}`);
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

'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Editing a local audience definition, and recording a size somebody measured.
 * Both write to our own tables only: nothing here reaches TikTok, and the size
 * is stored as a manual observation with the signed-in actor and the day.
 */
export function AudienceEditor({
  accountId,
  audienceId,
  name,
  excluded,
  canEditName,
}: {
  accountId: string;
  audienceId: string;
  name: string;
  excluded: boolean;
  /** A synced or seeded audience keeps its source name; its size can still be measured. */
  canEditName: boolean;
}) {
  const router = useRouter();
  const [draftName, setDraftName] = useState(name);
  const [draftExcluded, setDraftExcluded] = useState(excluded);
  const [size, setSize] = useState('');
  const [day, setDay] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(path: string, body: unknown, method: 'PATCH' | 'POST') {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/accounts/${accountId}/audiences/${audienceId}${path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(payload?.error?.message ?? 'تعذّر الحفظ');
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError('تعذّر الوصول للخادم');
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {canEditName ? (
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="اسم الجمهور"
          className="w-44 rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[12px]"
          value={draftName}
          onChange={(event) => setDraftName(event.target.value)}
          maxLength={160}
        />
        <label className="flex items-center gap-1 text-[11px] text-[color:var(--color-muted)]">
          <input
            type="checkbox"
            checked={draftExcluded}
            onChange={(event) => setDraftExcluded(event.target.checked)}
          />
          استبعاد داخلي
        </label>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void send('', { name: draftName, excluded: draftExcluded }, 'PATCH')}>
          حفظ التعديل
        </Button>
      </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="قياس يدوي"
          className="w-24 rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[12px]"
          value={size}
          inputMode="numeric"
          placeholder="الحجم"
          onChange={(event) => setSize(event.target.value.replace(/[^0-9]/g, ''))}
        />
        <input
          aria-label="يوم القياس"
          type="date"
          className="rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[12px]"
          value={day}
          onChange={(event) => setDay(event.target.value)}
        />
        <Button
          size="sm"
          variant="ghost"
          disabled={busy || size === ''}
          onClick={async () => {
            const ok = await send('/sizes', { size: Number(size), day }, 'POST');
            if (ok) setSize('');
          }}
        >
          تسجيل قياس يدوي
        </Button>
      </div>
      {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
    </div>
  );
}

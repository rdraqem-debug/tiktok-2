'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * The permission matrix is editable data: add a cell, revoke a cell. Both are
 * audited by the API and both survive a reload, because they are rows.
 */
const ACTIONS = [
  'report.read',
  'metric.read',
  'campaign.read',
  'campaign.write',
  'ad.read',
  'account.read',
  'audience.read',
  'audience.write',
  'coupon.read',
  'coupon.write',
  'wallet.read',
  'wallet.deposit',
  'change_request.read',
  'change_request.create',
  'change_request.approve',
  'grant.read',
  'grant.write',
  'audit.read',
  'alert.write',
  'import.write',
  'creative.write',
  'crm.pii.read',
  'tracking.read',
  'tracking.write',
];

const inputClass =
  'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';

async function readError(response: Response): Promise<string> {
  const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  return payload?.error?.message ?? `HTTP ${response.status}`;
}

export function GrantForm({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subject, setSubject] = useState('user:ops@raqeem.sa');
  const [action, setAction] = useState('report.read');
  const [effect, setEffect] = useState('allow');

  if (!open) {
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        صلاحية جديدة
      </Button>
    );
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
          const response = await fetch(`/api/accounts/${accountId}/grants`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ subject, action, client: 'api', effect }),
          });
          if (!response.ok) {
            setError(await readError(response));
            return;
          }
          setOpen(false);
          router.refresh();
        } catch {
          setError('network error');
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-[11px] text-[color:var(--color-muted)]">
          المستخدم
          <input className={inputClass} value={subject} onChange={(event) => setSubject(event.target.value)} required />
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          الإجراء
          <select className={inputClass} value={action} onChange={(event) => setAction(event.target.value)}>
            {ACTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          الأثر
          <select className={inputClass} value={effect} onChange={(event) => setEffect(event.target.value)}>
            <option value="allow">سماح</option>
            <option value="deny">منع</option>
          </select>
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" type="submit" disabled={busy}>
          {busy ? '...' : 'حفظ الصلاحية'}
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)} disabled={busy}>
          إلغاء
        </Button>
        {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
      </div>
    </form>
  );
}

export function RevokeGrant({ accountId, grantId }: { accountId: string; grantId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        disabled={busy}
        className="rounded-[8px] border border-[color:var(--color-line)] px-2 py-1 text-[11px] text-[color:var(--color-danger)] hover:border-[color:var(--color-danger)] disabled:opacity-50"
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const response = await fetch(`/api/accounts/${accountId}/grants/${grantId}/revoke`, { method: 'POST' });
            if (!response.ok) {
              setError(await readError(response));
              return;
            }
            router.refresh();
          } catch {
            setError('network error');
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? '...' : 'إلغاء'}
      </button>
      {error ? <span className="text-[10px] text-[color:var(--color-danger)]">{error}</span> : null}
    </span>
  );
}

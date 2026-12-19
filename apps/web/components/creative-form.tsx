'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Drafts are internal copy only: this form writes to our own table and nothing
 * here reaches TikTok. A draft can be checked by the policy gate like any ad.
 */
const TYPES = [
  { value: 'video', label: 'فيديو' },
  { value: 'image', label: 'صورة' },
];

type Draft = {
  id: string;
  name: string;
  type: string | null;
  hook: string | null;
  cta: string | null;
  duration: number | null;
};

const inputClass =
  'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';

async function readError(response: Response): Promise<string> {
  const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  return payload?.error?.message ?? `HTTP ${response.status}`;
}

export function CreativeDraftForm({
  accountId,
  campaigns,
}: {
  accountId: string;
  campaigns: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState('video');
  const [hook, setHook] = useState('');
  const [cta, setCta] = useState('');
  const [duration, setDuration] = useState('15');
  const [campaignId, setCampaignId] = useState(campaigns[0]?.id ?? '');

  if (!open) {
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        إبداع جديد (مسودة داخلية)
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
          const response = await fetch(`/api/accounts/${accountId}/creatives`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              name,
              type,
              hook,
              cta,
              duration: duration ? Number(duration) : null,
              campaignId: campaignId || null,
            }),
          });
          if (!response.ok) {
            setError(await readError(response));
            return;
          }
          setName('');
          setHook('');
          setCta('');
          setOpen(false);
          router.refresh();
        } catch {
          setError('network error');
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-[11px] text-[color:var(--color-muted)]">
          الاسم
          <input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} required minLength={3} />
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          النوع
          <select className={inputClass} value={type} onChange={(event) => setType(event.target.value)}>
            {TYPES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          الجملة الافتتاحية
          <input className={inputClass} value={hook} onChange={(event) => setHook(event.target.value)} />
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          الإجراء
          <input className={inputClass} value={cta} onChange={(event) => setCta(event.target.value)} />
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          المدة (ثانية)
          <input
            className={inputClass}
            type="number"
            min={1}
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
          />
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          الحملة
          <select className={inputClass} value={campaignId} onChange={(event) => setCampaignId(event.target.value)}>
            {campaigns.map((campaign) => (
              <option key={campaign.id} value={campaign.id}>
                {campaign.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={busy} type="submit">
          {busy ? '...' : 'حفظ المسودة'}
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)} disabled={busy}>
          إلغاء
        </Button>
        {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
      </div>
    </form>
  );
}

export function EditCreative({ accountId, creative }: { accountId: string; creative: Draft }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(creative.name);
  const [type, setType] = useState(creative.type ?? 'video');
  const [hook, setHook] = useState(creative.hook ?? '');
  const [cta, setCta] = useState(creative.cta ?? '');
  const [duration, setDuration] = useState(creative.duration === null ? '' : String(creative.duration));

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        تعديل
      </Button>
    );
  }

  return (
    <form
      className="flex flex-col gap-2 rounded-[8px] bg-[color:var(--color-surface-2)] p-2"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
          const response = await fetch(`/api/accounts/${accountId}/creatives/${creative.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              name,
              type,
              hook,
              cta,
              duration: duration ? Number(duration) : null,
            }),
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
      <input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} minLength={3} required />
      <select className={inputClass} value={type} onChange={(event) => setType(event.target.value)}>
        {TYPES.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <input className={inputClass} value={hook} onChange={(event) => setHook(event.target.value)} placeholder="الجملة الافتتاحية" />
      <input className={inputClass} value={cta} onChange={(event) => setCta(event.target.value)} placeholder="الإجراء" />
      <input
        className={inputClass}
        type="number"
        min={1}
        value={duration}
        onChange={(event) => setDuration(event.target.value)}
        placeholder="المدة"
      />
      <div className="flex items-center gap-2">
        <Button size="sm" type="submit" disabled={busy}>
          {busy ? '...' : 'حفظ'}
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)} disabled={busy}>
          إلغاء
        </Button>
        {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
      </div>
    </form>
  );
}

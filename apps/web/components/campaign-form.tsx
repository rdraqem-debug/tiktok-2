'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** Create a campaign, or edit a draft's own fields. One form, two verbs. */
const field = 'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';
const label = 'flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]';

const OBJECTIVES: [string, string][] = [
  ['TRAFFIC', 'زيارات'],
  ['LEAD_GENERATION', 'عملاء محتملون'],
  ['CONVERSIONS', 'تحويلات'],
  ['REACH', 'وصول'],
  ['VIDEO_VIEWS', 'مشاهدات فيديو'],
  ['APP_PROMOTION', 'ترويج تطبيق'],
];

export interface CampaignInit {
  id: string;
  name: string;
  objective: string | null;
  budget: string | null;
  budgetMode: string | null;
  startsAt: string | null;
  endsAt: string | null;
  destinationUrl: string | null;
}

function day(value: string | null | undefined): string {
  return value ? String(value).slice(0, 10) : '';
}

export function CampaignForm({
  accountId,
  campaign,
  approvalNote,
}: {
  accountId: string;
  campaign?: CampaignInit;
  approvalNote?: string;
}) {
  const router = useRouter();
  const editing = Boolean(campaign);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState(campaign?.name ?? '');
  const [objective, setObjective] = useState(campaign?.objective ?? 'TRAFFIC');
  const [budget, setBudget] = useState(campaign?.budget ?? '');
  const [budgetMode, setBudgetMode] = useState(campaign?.budgetMode ?? 'daily');
  const [startsAt, setStartsAt] = useState(day(campaign?.startsAt));
  const [endsAt, setEndsAt] = useState(day(campaign?.endsAt));
  const [destinationUrl, setDestinationUrl] = useState(campaign?.destinationUrl ?? '');

  if (!open) {
    return (
      <Button size="sm" variant={editing ? 'outline' : 'default'} onClick={() => setOpen(true)}>
        {editing ? 'تعديل بيانات الحملة' : 'حملة جديدة'}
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
        setNotice(null);
        try {
          const response = await fetch(`/api/accounts/${accountId}/campaigns${editing ? `/${campaign!.id}` : ''}`, {
            method: editing ? 'PATCH' : 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              name,
              objective,
              budget: Number(budget),
              budgetMode,
              startsAt: startsAt || null,
              endsAt: endsAt || null,
              destinationUrl,
            }),
          });
          const payload = (await response.json().catch(() => null)) as
            | { id?: string; error?: { message?: string }; pending?: boolean; message?: string }
            | null;
          if (!response.ok) {
            setError(payload?.error?.message ?? `HTTP ${response.status}`);
            return;
          }
          if (payload?.pending) {
            setNotice(payload.message ?? 'التعديل في قائمة الموافقات');
            router.refresh();
            return;
          }
          if (editing) {
            setOpen(false);
            router.refresh();
          } else if (payload?.id) {
            router.push(`/campaigns/${payload.id}`);
          } else {
            router.refresh();
          }
        } catch {
          setError('تعذّر الوصول للخادم');
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={label}>
          اسم الحملة
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
        </label>
        <label className={label}>
          الهدف
          <select className={field} value={objective} onChange={(e) => setObjective(e.target.value)}>
            {OBJECTIVES.map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          الميزانية (ر.س)
          <input
            className={field}
            type="number"
            min="1"
            step="0.01"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            required
          />
        </label>
        <label className={label}>
          نوع الميزانية
          <select className={field} value={budgetMode} onChange={(e) => setBudgetMode(e.target.value)}>
            <option value="daily">يومية</option>
            <option value="total">إجمالية</option>
          </select>
        </label>
        <label className={label}>
          تاريخ البداية
          <input className={field} type="date" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
        </label>
        <label className={label}>
          تاريخ النهاية
          <input className={field} type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
        </label>
        <label className={`${label} sm:col-span-2`}>
          الوجهة (رابط الهبوط)
          <input
            className={field}
            dir="ltr"
            type="url"
            placeholder="https://example.com/offer"
            value={destinationUrl}
            onChange={(e) => setDestinationUrl(e.target.value)}
            required
          />
        </label>
      </div>
      {approvalNote ? <p className="text-[10px] text-[color:var(--color-warn)]">{approvalNote}</p> : null}
      <div className="flex items-center gap-2">
        <Button size="sm" type="submit" disabled={busy}>
          {busy ? '...' : editing ? 'حفظ التعديل' : 'إنشاء مسودة'}
        </Button>
        {editing ? (
          <Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
            إلغاء
          </Button>
        ) : null}
        {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
        {notice ? <span className="text-[11px] text-[color:var(--color-warn)]">{notice}</span> : null}
      </div>
    </form>
  );
}

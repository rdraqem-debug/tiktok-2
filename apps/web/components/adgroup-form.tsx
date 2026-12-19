'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

const field = 'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';
const label = 'flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]';

const COUNTRIES: [string, string][] = [
  ['SA', 'السعودية'],
  ['AE', 'الإمارات'],
  ['EG', 'مصر'],
  ['KW', 'الكويت'],
  ['QA', 'قطر'],
  ['BH', 'البحرين'],
  ['OM', 'عمان'],
  ['JO', 'الأردن'],
];

const PLACEMENTS: [string, string][] = [
  ['tiktok', 'تيك توك'],
  ['pangle', 'بانجل'],
  ['global_app_bundle', 'شبكة التطبيقات'],
];

export interface AdGroupInit {
  id: string;
  name: string;
  targeting: {
    geo?: string[];
    ageMin?: number;
    ageMax?: number;
    gender?: string;
    interests?: string[];
    placements?: string[];
    audienceId?: string | null;
  };
  budget?: string | null;
}

export function AdGroupForm({
  accountId,
  campaignId,
  audiences,
  group,
  approvalNote,
}: {
  accountId: string;
  campaignId: string;
  audiences: { id: string; name: string; size: number }[];
  group?: AdGroupInit;
  approvalNote?: string;
}) {
  const router = useRouter();
  const editing = Boolean(group);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState(group?.name ?? '');
  const [country, setCountry] = useState(group?.targeting?.geo?.[0] ?? 'SA');
  const [ageMin, setAgeMin] = useState(String(group?.targeting?.ageMin ?? 18));
  const [ageMax, setAgeMax] = useState(String(group?.targeting?.ageMax ?? 44));
  const [gender, setGender] = useState(group?.targeting?.gender ?? 'all');
  const [interests, setInterests] = useState((group?.targeting?.interests ?? []).join(', '));
  const [placements, setPlacements] = useState<string[]>(
    group?.targeting?.placements?.length ? group.targeting.placements : ['tiktok'],
  );
  const [audienceId, setAudienceId] = useState(group?.targeting?.audienceId ?? '');
  const [budget, setBudget] = useState(group?.budget ?? '');

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {group ? 'تعديل المجموعة' : 'مجموعة إعلانية جديدة'}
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
          const response = await fetch(
            editing
              ? `/api/accounts/${accountId}/ad-groups/${group!.id}`
              : `/api/accounts/${accountId}/campaigns/${campaignId}/ad-groups`,
            {
            method: editing ? 'PATCH' : 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              name,
              country,
              ageMin: Number(ageMin),
              ageMax: Number(ageMax),
              gender,
              interests: interests
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean),
              placements,
              audienceId: audienceId || undefined,
              budget: budget ? Number(budget) : undefined,
            }),
          },
          );
          const payload = (await response.json().catch(() => null)) as
            | { error?: { message?: string }; pending?: boolean; message?: string }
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
          setOpen(false);
          setName('');
          router.refresh();
        } catch {
          setError('تعذّر الوصول للخادم');
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-2 sm:grid-cols-3">
        <label className={label}>
          اسم المجموعة
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
        </label>
        <label className={label}>
          الدولة
          <select className={field} value={country} onChange={(e) => setCountry(e.target.value)}>
            {COUNTRIES.map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          الجمهور من صفحة الجماهير
          <select className={field} value={audienceId} onChange={(e) => setAudienceId(e.target.value)}>
            <option value="">بلا جمهور محفوظ</option>
            {audiences.map((audience) => (
              <option key={audience.id} value={audience.id}>
                {audience.name} ({audience.size.toLocaleString()})
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          العمر من
          <input className={field} type="number" min="13" max="65" value={ageMin} onChange={(e) => setAgeMin(e.target.value)} />
        </label>
        <label className={label}>
          العمر إلى
          <input className={field} type="number" min="13" max="65" value={ageMax} onChange={(e) => setAgeMax(e.target.value)} />
        </label>
        <label className={label}>
          الجنس
          <select className={field} value={gender} onChange={(e) => setGender(e.target.value)}>
            <option value="all">الجميع</option>
            <option value="male">رجال</option>
            <option value="female">نساء</option>
          </select>
        </label>
        <label className={`${label} sm:col-span-2`}>
          الاهتمامات (مفصولة بفاصلة)
          <input
            className={field}
            placeholder="سفر, عروض فنادق"
            value={interests}
            onChange={(e) => setInterests(e.target.value)}
          />
        </label>
        <label className={label}>
          ميزانية المجموعة (اختياري)
          <input className={field} type="number" min="1" step="0.01" value={budget} onChange={(e) => setBudget(e.target.value)} />
        </label>
        <div className={`${label} sm:col-span-3`}>
          أماكن الظهور
          <div className="flex flex-wrap gap-3 pt-1">
            {PLACEMENTS.map(([value, text]) => (
              <label key={value} className="flex items-center gap-1 text-[11px] text-[color:var(--color-ink)]">
                <input
                  type="checkbox"
                  checked={placements.includes(value)}
                  onChange={(e) =>
                    setPlacements((current) =>
                      e.target.checked ? [...current, value] : current.filter((item) => item !== value),
                    )
                  }
                />
                {text}
              </label>
            ))}
          </div>
        </div>
      </div>
      {approvalNote ? <p className="text-[10px] text-[color:var(--color-warn)]">{approvalNote}</p> : null}
      <div className="flex items-center gap-2">
        <Button size="sm" type="submit" disabled={busy}>
          {busy ? '...' : editing ? 'حفظ تعديل المجموعة' : 'حفظ المجموعة'}
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
          إلغاء
        </Button>
        {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
        {notice ? <span className="text-[11px] text-[color:var(--color-warn)]">{notice}</span> : null}
      </div>
    </form>
  );
}

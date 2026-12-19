'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * The policy table is editable data: a rule is a pattern, a severity and the
 * words that explain it. Every write is audited by the API, and the effect shows
 * up the next time a creative is checked.
 */
const CATEGORIES = [
  { value: 'health', label: 'صحة' },
  { value: 'claims', label: 'ادعاءات' },
  { value: 'pricing', label: 'أسعار' },
  { value: 'pressure', label: 'ضغط' },
  { value: 'contact', label: 'تواصل' },
  { value: 'comparison', label: 'مقارنة' },
  { value: 'other', label: 'أخرى' },
];

export type RuleRow = {
  code: string;
  category: string;
  severity: 'block' | 'warn';
  titleAr: string;
  descriptionAr: string;
  pattern: string;
  active: boolean;
};

const inputClass =
  'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';

async function readError(response: Response): Promise<string> {
  const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  return payload?.error?.message ?? `HTTP ${response.status}`;
}

function Fields({
  rule,
  codeLocked,
  state,
}: {
  rule?: RuleRow;
  codeLocked: boolean;
  state: {
    code: string;
    setCode: (value: string) => void;
    category: string;
    setCategory: (value: string) => void;
    severity: string;
    setSeverity: (value: string) => void;
    title: string;
    setTitle: (value: string) => void;
    description: string;
    setDescription: (value: string) => void;
    pattern: string;
    setPattern: (value: string) => void;
    active: boolean;
    setActive: (value: boolean) => void;
  };
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="text-[11px] text-[color:var(--color-muted)]">
        الكود
        <input
          className={inputClass}
          value={state.code}
          onChange={(event) => state.setCode(event.target.value)}
          disabled={codeLocked}
          placeholder="banned_word"
          required
        />
      </label>
      <label className="text-[11px] text-[color:var(--color-muted)]">
        التصنيف
        <select className={inputClass} value={state.category} onChange={(event) => state.setCategory(event.target.value)}>
          {CATEGORIES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="text-[11px] text-[color:var(--color-muted)]">
        الخطورة
        <select className={inputClass} value={state.severity} onChange={(event) => state.setSeverity(event.target.value)}>
          <option value="block">مانع</option>
          <option value="warn">تحذير</option>
        </select>
      </label>
      <label className="text-[11px] text-[color:var(--color-muted)]">
        العنوان
        <input className={inputClass} value={state.title} onChange={(event) => state.setTitle(event.target.value)} required />
      </label>
      <label className="text-[11px] text-[color:var(--color-muted)] sm:col-span-2">
        الوصف
        <input
          className={inputClass}
          value={state.description}
          onChange={(event) => state.setDescription(event.target.value)}
        />
      </label>
      <label className="text-[11px] text-[color:var(--color-muted)] sm:col-span-2">
        النمط (تعبير نمطي في Postgres)
        <input
          className={`${inputClass} font-mono`}
          value={state.pattern}
          onChange={(event) => state.setPattern(event.target.value)}
          dir="ltr"
          required
        />
      </label>
      <label className="flex items-center gap-2 text-[11px] text-[color:var(--color-muted)]">
        <input type="checkbox" checked={state.active} onChange={(event) => state.setActive(event.target.checked)} />
        مفعّلة
      </label>
      {rule ? <input type="hidden" value={rule.code} readOnly /> : null}
    </div>
  );
}

export function RuleForm({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [category, setCategory] = useState('other');
  const [severity, setSeverity] = useState('warn');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [pattern, setPattern] = useState('');
  const [active, setActive] = useState(true);

  if (!open) {
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        قاعدة جديدة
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
          const response = await fetch(`/api/accounts/${accountId}/policy-rules`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ code, category, severity, titleAr: title, descriptionAr: description, pattern, active }),
          });
          if (!response.ok) {
            setError(await readError(response));
            return;
          }
          setOpen(false);
          setCode('');
          setTitle('');
          setDescription('');
          setPattern('');
          router.refresh();
        } catch {
          setError('network error');
        } finally {
          setBusy(false);
        }
      }}
    >
      <Fields
        codeLocked={false}
        state={{
          code,
          setCode,
          category,
          setCategory,
          severity,
          setSeverity,
          title,
          setTitle,
          description,
          setDescription,
          pattern,
          setPattern,
          active,
          setActive,
        }}
      />
      <div className="flex items-center gap-2">
        <Button size="sm" type="submit" disabled={busy}>
          {busy ? '...' : 'حفظ القاعدة'}
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)} disabled={busy}>
          إلغاء
        </Button>
        {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
      </div>
    </form>
  );
}

export function EditRule({ accountId, rule }: { accountId: string; rule: RuleRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState(rule.code);
  const [category, setCategory] = useState(rule.category);
  const [severity, setSeverity] = useState<string>(rule.severity);
  const [title, setTitle] = useState(rule.titleAr);
  const [description, setDescription] = useState(rule.descriptionAr);
  const [pattern, setPattern] = useState(rule.pattern);
  const [active, setActive] = useState(rule.active);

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
          const response = await fetch(`/api/accounts/${accountId}/policy-rules/${rule.code}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ category, severity, titleAr: title, descriptionAr: description, pattern, active }),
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
      <Fields
        rule={rule}
        codeLocked
        state={{
          code,
          setCode,
          category,
          setCategory,
          severity,
          setSeverity,
          title,
          setTitle,
          description,
          setDescription,
          pattern,
          setPattern,
          active,
          setActive,
        }}
      />
      <div className="flex items-center gap-2">
        <Button size="sm" type="submit" disabled={busy}>
          {busy ? '...' : 'حفظ التعديل'}
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)} disabled={busy}>
          إلغاء
        </Button>
        {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
      </div>
    </form>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

interface Field {
  field: string;
  label: string;
  ops: string[];
  kind?: 'number' | 'text' | 'boolean';
  options?: string[] | null;
}

interface Rule {
  field: string;
  op: string;
  value: string;
}

const OPTION_LABEL: Record<string, string> = {
  hot: 'ساخن',
  warm: 'دافئ',
  cold: 'بارد',
  opted_in: 'موافق',
  opted_out: 'رافض',
  email: 'بريد',
  sms: 'SMS',
  whatsapp: 'واتساب',
};

const OP_LABEL: Record<string, string> = {
  gte: '≥',
  lte: '≤',
  eq: '=',
  ne: '≠',
};

/**
 * The builder previews before it saves: a count and who matched, and why each
 * one matched, so a rule that matches nobody is visible before a campaign is
 * ever pinned to it.
 */
export function SegmentBuilder({ fields, account }: { fields: Field[]; account: string }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rules, setRules] = useState<Rule[]>([{ field: fields[0]?.field ?? '', op: fields[0]?.ops[0] ?? 'gte', value: '' }]);
  const [preview, setPreview] = useState<{ count: number; sample: Array<Record<string, unknown>> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const definition = {
    all: rules
      .filter((rule) => rule.field && rule.value !== '')
      .map((rule) => ({
        field: rule.field,
        op: rule.op,
        value: /^-?\d+(\.\d+)?$/.test(rule.value) ? Number(rule.value) : rule.value,
      })),
  };

  function update(index: number, patch: Partial<Rule>) {
    setRules((current) => current.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)));
    setPreview(null);
  }

  async function runPreview() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/accounts/${account}/segments/preview`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ definition, limit: 10 }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { count?: number; sample?: Array<Record<string, unknown>>; error?: { message?: string } }
        | null;
      if (!response.ok) {
        setError(payload?.error?.message ?? 'تعذّر حساب المعاينة');
        return;
      }
      setPreview({ count: payload?.count ?? 0, sample: payload?.sample ?? [] });
    } catch {
      setError('تعذّر الوصول للخادم');
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/accounts/${account}/segments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, description: description || undefined, definition }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { id?: string; error?: { message?: string } }
        | null;
      if (!response.ok || !payload?.id) {
        setError(payload?.error?.message ?? 'تعذّر حفظ الشريحة');
        return;
      }
      router.push(`/segments/${payload.id}`);
    } catch {
      setError('تعذّر الوصول للخادم');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 text-[12px]">
      <label className="flex flex-col gap-1">
        <span className="text-[11px] text-[color:var(--color-muted)]">اسم الشريحة</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1"
          placeholder="حجوزات الشهر فوق ٥٠٠"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[11px] text-[color:var(--color-muted)]">وصف (اختياري)</span>
        <input
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          className="rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1"
        />
      </label>

      <div className="flex flex-col gap-2">
        <span className="text-[11px] text-[color:var(--color-muted)]">القواعد (كلها معًا)</span>
        {rules.map((rule, index) => {
          const meta = fields.find((field) => field.field === rule.field);
          return (
            <div key={index} className="flex flex-wrap items-center gap-2">
              <select
                value={rule.field}
                onChange={(event) => {
                  const next = fields.find((field) => field.field === event.target.value);
                  update(index, { field: event.target.value, op: next?.ops[0] ?? 'gte' });
                }}
                className="rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1"
              >
                {fields.map((field) => (
                  <option key={field.field} value={field.field}>
                    {field.label}
                  </option>
                ))}
              </select>
              <select
                value={rule.op}
                onChange={(event) => update(index, { op: event.target.value })}
                className="rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1"
              >
                {(meta?.ops ?? ['eq']).map((op) => (
                  <option key={op} value={op}>
                    {OP_LABEL[op] ?? op}
                  </option>
                ))}
              </select>
              {meta?.options && meta.options.length > 0 ? (
                // An enumerated field gets a select: nobody should be able to type
                // "hot" wrong and end up with an audience of nobody.
                <select
                  value={rule.value}
                  onChange={(event) => update(index, { value: event.target.value })}
                  className="rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1"
                >
                  <option value="">اختر…</option>
                  {meta.options.map((option) => (
                    <option key={option} value={option}>
                      {OPTION_LABEL[option] ?? option}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={rule.value}
                  inputMode={meta?.kind === 'number' ? 'numeric' : undefined}
                  onChange={(event) => update(index, { value: event.target.value })}
                  className="w-28 rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1"
                />
              )}
              {rules.length > 1 ? (
                <Button size="sm" variant="ghost" onClick={() => setRules(rules.filter((_, i) => i !== index))}>
                  حذف
                </Button>
              ) : null}
            </div>
          );
        })}
        <div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setRules([...rules, { field: fields[0]?.field ?? '', op: fields[0]?.ops[0] ?? 'gte', value: '' }])}
          >
            قاعدة أخرى
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" disabled={busy || definition.all.length === 0} onClick={() => void runPreview()}>
          معاينة
        </Button>
        <Button size="sm" disabled={busy || !name || definition.all.length === 0} onClick={() => void save()}>
          حفظ الشريحة
        </Button>
        {preview ? <span className="text-[11px] text-[color:var(--color-muted)]">يطابق الآن: {preview.count}</span> : null}
      </div>

      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}

      {preview && preview.sample.length > 0 ? (
        <div className="rounded-[6px] border border-[color:var(--color-line)] p-2">
          <div className="mb-1 text-[11px] text-[color:var(--color-muted)]">أول {preview.sample.length} مطابق، ولماذا</div>
          <ul className="flex flex-col gap-1">
            {preview.sample.map((row) => (
              <li key={String(row.contactKey)} className="text-[11px]">
                <span className="font-medium">{String(row.contactKey)}</span>
                {' — '}
                {(row.matched as Array<Record<string, unknown>> | undefined)?.map((match, i) => (
                  <span key={i}>
                    {String(match.label ?? match.field)} {OP_LABEL[String(match.op)] ?? String(match.op)} {String(match.value)}
                    {' (القيمة: '}
                    {String(match.actual)}
                    {') '}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {preview && preview.count === 0 ? (
        <p className="text-[11px] text-[color:var(--color-muted)]">
          لا أحد يطابق هذه القواعد الآن. الشريحة تُحفظ، لكن حملة عليها ستُرفض بـ segment_empty حتى يتغير الواقع.
        </p>
      ) : null}
    </div>
  );
}

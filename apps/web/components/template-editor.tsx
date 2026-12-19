'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { TemplateRow, TemplateVariableRow } from '@/lib/types';

const input =
  'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';

const CHANNELS: Array<{ value: 'whatsapp' | 'email' | 'sms'; label: string }> = [
  { value: 'whatsapp', label: 'واتساب' },
  { value: 'email', label: 'بريد' },
  { value: 'sms', label: 'SMS' },
];

function placeholders(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)) {
    const name = match[1];
    if (name) found.add(name);
  }
  return [...found];
}

/** Arabic SMS is UCS-2: 70 characters in the first segment, 67 after. */
function segments(text: string): number {
  const length = [...text].length;
  if (length === 0) return 1;
  if (length <= 70) return 1;
  return 1 + Math.ceil((length - 70) / 67);
}

/**
 * The library editor. A WhatsApp row's words come from Meta, so here they are
 * read-only; an email or SMS row is authored, and editing an approved one writes
 * the next version as a draft (the API decides that, the screen just says so).
 */
export function TemplateEditor({ accountId, template }: { accountId: string; template?: TemplateRow }) {
  const router = useRouter();
  const [channel, setChannel] = useState<'whatsapp' | 'email' | 'sms'>(template?.channel ?? 'email');
  const [nameAr, setNameAr] = useState(template?.nameAr ?? '');
  const [slug, setSlug] = useState(template?.slug ?? '');
  const [language, setLanguage] = useState(template?.language ?? 'ar');
  const [category, setCategory] = useState(template?.category ?? 'marketing');
  const [subject, setSubject] = useState(template?.subject ?? '');
  const [bodyText, setBodyText] = useState(template?.bodyText ?? '');
  const [bodyHtml, setBodyHtml] = useState(template?.bodyHtml ?? '');
  const [variables, setVariables] = useState<TemplateVariableRow[]>(template?.variables ?? []);
  const [preview, setPreview] = useState<{ ok: boolean; subject?: string | null; text?: string; html?: string | null; reason?: string; smsSegments?: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const derived = template?.channel === 'whatsapp';
  const declared = [...new Set([...placeholders(bodyText), ...placeholders(bodyHtml)])];

  const variablesPayload = (): TemplateVariableRow[] =>
    declared.map((name) => {
      const found = variables.find((variable) => variable.name === name);
      return { name, label_ar: found?.label_ar ?? name, sample: found?.sample ?? '', required: found?.required ?? true, source: found?.source ?? 'contact' };
    });

  const call = async (label: string, path: string, body: Record<string, unknown>) => {
    setBusy(label);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        const errorBody = payload as { error?: { message?: string } } | null;
        setError(errorBody?.error?.message ?? `HTTP ${response.status}`);
        return null;
      }
      return payload;
    } catch {
      setError('تعذّر الوصول إلى الخادم');
      return null;
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    const body = {
      channel,
      slug,
      nameAr,
      language,
      category,
      subject: channel === 'email' ? subject : null,
      bodyText,
      bodyHtml: channel === 'email' ? bodyHtml : null,
      variables: variablesPayload(),
    };
    const created = template
      ? await call('save', `/api/accounts/${accountId}/templates/${template.id}`, body)
      : await call('save', `/api/accounts/${accountId}/templates`, body);
    if (!created) return;
    const id = String(created.id ?? template?.id ?? '');
    setMessage(template ? 'حُفظ. القالب المعتمد يُكتب كإصدار جديد بحالة مسودة.' : 'أُنشئ القالب كمسودة.');
    router.push(`/templates/${id}`);
    router.refresh();
  };

  const runPreview = async () => {
    if (!template) {
      setError('احفظ القالب أولاً لتظهر المعاينة من الصف المخزَّن');
      return;
    }
    const values: Record<string, string> = {};
    for (const variable of variablesPayload()) values[variable.name] = variable.sample ?? '';
    const result = await call('preview', `/api/accounts/${accountId}/templates/${template.id}/preview`, { variables: values });
    if (result) setPreview(result as never);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 md:grid-cols-2">
        <label className="text-[11px] text-[color:var(--color-muted)]">
          القناة
          <select className={input} value={channel} onChange={(event) => setChannel(event.target.value as 'whatsapp' | 'email' | 'sms')} disabled={Boolean(template)}>
            {CHANNELS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          الاسم الظاهر
          <input className={input} value={nameAr} onChange={(event) => setNameAr(event.target.value)} />
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          المعرّف (a-z0-9_)
          <input className={input} dir="ltr" value={slug} onChange={(event) => setSlug(event.target.value)} disabled={Boolean(template)} />
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          اللغة
          <input className={input} dir="ltr" value={language} onChange={(event) => setLanguage(event.target.value)} />
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          التصنيف
          <input className={input} dir="ltr" value={category} onChange={(event) => setCategory(event.target.value)} />
        </label>
        {channel === 'email' ? (
          <label className="text-[11px] text-[color:var(--color-muted)]">
            الموضوع
            <input className={input} value={subject} onChange={(event) => setSubject(event.target.value)} />
          </label>
        ) : null}
      </div>

      {derived ? (
        <p className="rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] p-2 text-[11px] text-[color:var(--color-muted)]">
          قالب واتساب: النص يأتي من ميتا ولا يُحرَّر هنا. الحالة المعروضة هي حالة ميتا، والاعتماد يُقرأ منها وقت الإرسال.
        </p>
      ) : null}

      <label className="text-[11px] text-[color:var(--color-muted)]">
        النص ({channel === 'sms' ? `مقاطع UCS-2: ${segments(bodyText)}` : '{{variable}} للعناصر'})
        <textarea className={`${input} min-h-[120px]`} value={bodyText} onChange={(event) => setBodyText(event.target.value)} readOnly={derived} />
      </label>
      {channel === 'sms' && segments(bodyText) > 3 ? (
        <p className="text-[11px] text-[color:var(--color-danger)]">أكثر من 3 مقاطع: الإرسال يُرفض بسبب sms_too_long.</p>
      ) : null}

      {channel === 'email' ? (
        <label className="text-[11px] text-[color:var(--color-muted)]">
          نسخة HTML (نفس المتغيرات)
          <textarea className={`${input} min-h-[100px]`} dir="ltr" value={bodyHtml} onChange={(event) => setBodyHtml(event.target.value)} readOnly={derived} />
        </label>
      ) : null}

      {declared.length > 0 ? (
        <div className="rounded-[8px] border border-[color:var(--color-line)] p-2">
          <p className="mb-2 text-[11px] text-[color:var(--color-muted)]">المتغيرات</p>
          <table className="w-full text-right text-[11px]">
            <thead className="text-[color:var(--color-muted)]">
              <tr>
                <th className="px-2 py-1 font-normal">المتغير</th>
                <th className="px-2 py-1 font-normal">الوصف</th>
                <th className="px-2 py-1 font-normal">قيمة للمعاينة</th>
                <th className="px-2 py-1 font-normal">إلزامي</th>
              </tr>
            </thead>
            <tbody>
              {declared.map((name) => {
                const found = variables.find((variable) => variable.name === name) ?? { name, required: true };
                return (
                  <tr key={name} className="border-t border-[color:var(--color-line)]">
                    <td className="px-2 py-1" dir="ltr">{`{{${name}}}`}</td>
                    <td className="px-2 py-1">
                      <input
                        className={input}
                        value={found.label_ar ?? ''}
                        onChange={(event) =>
                          setVariables((current) => [...current.filter((variable) => variable.name !== name), { ...found, name, label_ar: event.target.value }])
                        }
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        className={input}
                        value={found.sample ?? ''}
                        onChange={(event) =>
                          setVariables((current) => [...current.filter((variable) => variable.name !== name), { ...found, name, sample: event.target.value }])
                        }
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="checkbox"
                        checked={found.required ?? true}
                        onChange={(event) =>
                          setVariables((current) => [...current.filter((variable) => variable.name !== name), { ...found, name, required: event.target.checked }])
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}
      {message ? <p className="text-[11px] text-[color:var(--color-ok)]">{message}</p> : null}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="button" disabled={busy !== null || nameAr.trim().length < 2 || slug.trim().length < 2} onClick={() => void save()}>
          {busy === 'save' ? 'جارٍ الحفظ…' : template ? 'احفظ' : 'أنشئ القالب'}
        </Button>
        {template ? (
          <Button size="sm" type="button" variant="outline" disabled={busy !== null} onClick={() => void runPreview()}>
            {busy === 'preview' ? 'جارٍ العرض…' : 'اعرض بمتغيرات العينة'}
          </Button>
        ) : null}
      </div>

      {preview ? (
        <div className="rounded-[8px] border border-[color:var(--color-line)] p-2 text-[12px]">
          {preview.ok ? (
            <>
              {preview.subject ? <p className="text-[11px] text-[color:var(--color-muted)]">الموضوع: {preview.subject}</p> : null}
              <p className="mt-1 whitespace-pre-wrap">{preview.text}</p>
              {preview.smsSegments ? <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">المقاطع: {preview.smsSegments}</p> : null}
            </>
          ) : (
            <p className="text-[color:var(--color-danger)]">لا يُعرض: {preview.reason}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

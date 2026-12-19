'use client';

import { useEffect, useRef, useState } from 'react';

interface Field {
  key: string;
  name_ar: string;
  type: string;
  required?: boolean;
}

/**
 * The public form. The honeypot and the timestamp are part of the form, not an
 * afterthought: they are two of the six things that keep this from being a free
 * spam endpoint.
 */
export function PublicForm({
  publicKey,
  fields,
  consentText,
  consentChannels,
}: {
  publicKey: string;
  fields: Field[];
  consentText: string;
  consentChannels: string[];
}) {
  const startedAt = useRef<number>(Date.now());
  const [values, setValues] = useState<Record<string, string>>({});
  const [honeypot, setHoneypot] = useState('');
  const [consent, setConsent] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submissionId = useRef<string>('');

  useEffect(() => {
    const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now());
    submissionId.current = random;
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const params = new URLSearchParams(window.location.search);
    try {
      const response = await fetch(`/api/f/${publicKey}/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          submission_id: submissionId.current,
          _t: startedAt.current,
          _hp: honeypot,
          consent,
          ...values,
          utm: Object.fromEntries([...params].filter(([key]) => key.startsWith('utm_') || key === 'ctwa_clid' || key === 'ttclid')),
        }),
      });
      const payload = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; redirectUrl?: string; whatsappNumber?: string; detail?: string } | null;
      if (!response.ok || payload?.ok === false) {
        setError(payload?.detail === 'phone_required' ? 'رقم الجوال مطلوب: بدونه لا يمكن حفظ الطلب.' : 'تعذّر الإرسال، راجع البيانات وحاول مرة أخرى.');
        return;
      }
      if (payload?.redirectUrl) {
        window.location.href = payload.redirectUrl;
        return;
      }
      setDone(payload?.message ?? 'تم الاستلام، شكرًا لك');
    } catch {
      setError('تعذّر الوصول للخادم');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return <p className="rounded-[8px] border border-[color:var(--color-line)] px-3 py-3 text-[13px]">{done}</p>;
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 text-[13px]">
      {fields.map((field) => (
        <label key={field.key} className="flex flex-col gap-1">
          <span className="text-[11px] text-[color:var(--color-muted)]">
            {field.name_ar}
            {field.required ? ' *' : ''}
          </span>
          {field.type === 'textarea' ? (
            <textarea
              value={values[field.key] ?? ''}
              required={field.required}
              rows={3}
              onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
              className="rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1"
            />
          ) : (
            <input
              type={field.type === 'tel' ? 'tel' : field.type === 'email' ? 'email' : 'text'}
              inputMode={field.type === 'tel' ? 'tel' : undefined}
              value={values[field.key] ?? ''}
              required={field.required}
              onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
              className="rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1"
            />
          )}
        </label>
      ))}
      <input
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        value={honeypot}
        onChange={(event) => setHoneypot(event.target.value)}
        className="hidden"
        name="_hp"
      />
      <label className="mt-1 flex items-start gap-2 text-[11px]">
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-0.5" />
        <span>{consentText}</span>
      </label>
      <p className="text-[10px] text-[color:var(--color-muted)]">
        {consentChannels.includes('email') ? 'الموافقة على البريد تُعد مطالبة حتى يؤكّدها صاحبها.' : 'الموافقة من نموذج تُعد مطالبة حتى يؤكّدها صاحبها بردّ أو تأكيد.'}
      </p>
      <button type="submit" disabled={busy} className="mt-1 rounded-[6px] bg-[color:var(--color-accent)] px-3 py-2 text-[12px] text-[color:var(--color-accent-ink)]">
        {busy ? 'جارٍ الإرسال…' : 'أرسل'}
      </button>
      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}
    </form>
  );
}

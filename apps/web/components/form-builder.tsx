'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

interface FieldRow {
  key: string;
  name_ar: string;
  type: 'text' | 'tel' | 'email' | 'textarea' | 'select';
  required: boolean;
}

const DEFAULT_FIELDS: FieldRow[] = [
  { key: 'name', name_ar: 'الاسم', type: 'text', required: true },
  { key: 'phone', name_ar: 'رقم الجوال', type: 'tel', required: true },
  { key: 'email', name_ar: 'البريد الإلكتروني', type: 'email', required: false },
];

export function FormBuilder({ account }: { account: string }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [consentText, setConsentText] = useState('موافق إن رقيم يبعتلي عروض ورسائل على واتساب على الرقم اللي كتبته.');
  const [channels, setChannels] = useState<{ whatsapp: boolean; email: boolean; sms: boolean }>({ whatsapp: true, email: false, sms: false });
  const [fields, setFields] = useState<FieldRow[]>(DEFAULT_FIELDS);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selected = (['whatsapp', 'email', 'sms'] as const).filter((channel) => channels[channel]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/accounts/${account}/forms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          fields: fields.map((field) => ({ ...field, options: field.type === 'select' ? [] : undefined })),
          consentText,
          consentChannels: selected,
        }),
      });
      const payload = (await response.json().catch(() => null)) as { id?: string; error?: { message?: string } } | null;
      if (!response.ok || !payload?.id) {
        setError(payload?.error?.message ?? 'تعذّر إنشاء النموذج');
        return;
      }
      router.push(`/forms/${payload.id}`);
    } catch {
      setError('تعذّر الوصول للخادم');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 text-[12px]">
      <label className="flex flex-col gap-1">
        <span className="text-[11px] text-[color:var(--color-muted)]">اسم النموذج</span>
        <input value={name} onChange={(event) => setName(event.target.value)} className="rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1" placeholder="عرض رمضان" />
      </label>

      <div className="flex flex-col gap-2">
        <span className="text-[11px] text-[color:var(--color-muted)]">الحقول (12 كحد أقصى)</span>
        {fields.map((field, index) => (
          <div key={index} className="flex flex-wrap items-center gap-2">
            <input
              value={field.name_ar}
              onChange={(event) => setFields(fields.map((row, i) => (i === index ? { ...row, name_ar: event.target.value } : row)))}
              className="w-40 rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1"
            />
            <select
              value={field.type}
              onChange={(event) => setFields(fields.map((row, i) => (i === index ? { ...row, type: event.target.value as FieldRow['type'] } : row)))}
              className="rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1"
            >
              <option value="text">نص</option>
              <option value="tel">جوال</option>
              <option value="email">بريد</option>
              <option value="textarea">نص طويل</option>
            </select>
            <label className="flex items-center gap-1 text-[11px]">
              <input type="checkbox" checked={field.required} onChange={(event) => setFields(fields.map((row, i) => (i === index ? { ...row, required: event.target.checked } : row)))} />
              مطلوب
            </label>
            {fields.length > 1 ? (
              <Button size="sm" variant="ghost" type="button" onClick={() => setFields(fields.filter((_, i) => i !== index))}>حذف</Button>
            ) : null}
          </div>
        ))}
        <div>
          <Button size="sm" variant="outline" type="button" disabled={fields.length >= 12} onClick={() => setFields([...fields, { key: `field_${fields.length + 1}`, name_ar: 'حقل', type: 'text', required: false }])}>
            حقل آخر
          </Button>
        </div>
        <p className="text-[11px] text-[color:var(--color-muted)]">
          حقل الجوال مطلوب دائمًا: كل جهة اتصال في النظام مفتاحها أرقام الجوال، فطلب بلا رقم لا مكان له.
        </p>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-[11px] text-[color:var(--color-muted)]">نص الموافقة (يُحفظ مع كل موافقة)</span>
        <textarea value={consentText} onChange={(event) => setConsentText(event.target.value)} rows={2} className="rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1" />
      </label>

      <div className="flex items-center gap-3 text-[11px]">
        <span className="text-[color:var(--color-muted)]">قنوات الموافقة:</span>
        {(['whatsapp', 'email', 'sms'] as const).map((channel) => (
          <label key={channel} className="flex items-center gap-1">
            <input type="checkbox" checked={channels[channel]} onChange={(event) => setChannels({ ...channels, [channel]: event.target.checked })} />
            {channel === 'whatsapp' ? 'واتساب' : channel === 'email' ? 'بريد' : 'SMS'}
          </label>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <Button size="sm" type="button" disabled={busy || !name || selected.length === 0} onClick={() => void save()}>
          إنشاء النموذج
        </Button>
        <span className="text-[10px] text-[color:var(--color-muted)]">يُنشأ كمسودة حتى تنشره.</span>
      </div>
      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}
    </div>
  );
}

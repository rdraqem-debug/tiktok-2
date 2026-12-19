'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { EmailCampaignPreview, TemplateRow } from '@/lib/types';

const input =
  'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';

export function EmailCampaignForm({
  accountId,
  templates,
  addressCount,
  channel = 'email',
}: {
  accountId: string;
  templates: TemplateRow[];
  addressCount: number;
  channel?: 'email' | 'sms';
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? '');
  const [preview, setPreview] = useState<EmailCampaignPreview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const body = () => ({
    name,
    templateId,
    audience: { kind: 'addresses' as const, channel },
  });

  const call = async (label: string, path: string) => {
    setBusy(label);
    setError(null);
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body()),
      });
      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        const errorBody = payload as { error?: { message?: string } } | null;
        setError(errorBody?.error?.message ?? `HTTP ${response.status}`);
        return;
      }
      if (label === 'preview') setPreview(payload as unknown as EmailCampaignPreview);
      if (label === 'create') {
        const created = payload as { id?: string } | null;
        if (created?.id) router.push(`/email/${created.id}`);
      }
    } catch {
      setError('تعذّر الوصول إلى الخادم');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 md:grid-cols-2">
        <label className="text-[11px] text-[color:var(--color-muted)]">
          اسم الحملة
          <input className={input} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          القالب المعتمد
          <select className={input} value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.nameAr} (v{template.version})
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className="text-[11px] text-[color:var(--color-muted)]">
        {channel === 'sms'
          ? `الجمهور: الأرقام المسجَّلة لقناة SMS — ${addressCount} رقمًا. الموافقة وسقف التكرار ومعرّف المرسل المعتمد تُطبَّق لكل رقم وقت الإرسال.`
          : `الجمهور: العناوين المسجَّلة لقناة البريد — ${addressCount} عنوانًا. الموافقة وسقف التكرار يُطبَّقان لكل عنوان على حدة وقت الإرسال.`}
      </p>

      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="button" variant="outline" disabled={busy !== null} onClick={() => void call('preview', `/api/accounts/${accountId}/${channel}/campaigns/preview`)}>
          {busy === 'preview' ? 'جارٍ الحساب…' : 'اعرض العدد والمعاينة'}
        </Button>
        <Button size="sm" type="button" disabled={busy !== null || name.trim().length < 2 || addressCount === 0} onClick={() => void call('create', `/api/accounts/${accountId}/${channel}/campaigns`)}>
          {busy === 'create' ? 'جارٍ الإنشاء…' : 'أنشئ الحملة'}
        </Button>
      </div>

      {preview ? (
        <div className="rounded-[8px] border border-[color:var(--color-line)] p-2 text-[12px]">
          <p>
            المستلمون: <strong>{preview.recipientCount}</strong>
            {preview.note ? ` · ${preview.note}` : ''}
          </p>
          <p className={preview.templateApproved ? 'text-[color:var(--color-ok)]' : 'text-[color:var(--color-danger)]'}>
            {preview.templateApproved ? 'القالب معتمد' : 'القالب غير معتمد: الإرسال سيُرفض'}
          </p>
          {preview.previews.length > 0 ? (
            <table className="mt-2 w-full text-right text-[11px]">
              <thead className="text-[color:var(--color-muted)]">
                <tr>
                  <th className="px-2 py-1 font-normal">{channel === 'sms' ? 'الرقم' : 'العنوان'}</th>
                  <th className="px-2 py-1 font-normal">الاسم</th>
                  <th className="px-2 py-1 font-normal">النص كما سيصل</th>
                </tr>
              </thead>
              <tbody>
                {preview.previews.slice(0, 50).map((entry) => (
                  <tr key={entry.address ?? entry.contactKey} className="border-t border-[color:var(--color-line)]">
                    <td className="px-2 py-1" dir="ltr">{entry.address ?? entry.contactKey}</td>
                    <td className="px-2 py-1">{entry.name ?? '—'}</td>
                    <td className="px-2 py-1">{entry.ok ? entry.body : `لا يُعرض: ${entry.reason}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

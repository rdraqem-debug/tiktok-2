'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

const input =
  'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';

interface Preview {
  batchId: string;
  wouldCreate: number;
  duplicates: Array<{ address: string; reason: string }>;
  optedOut?: Array<{ address: string; reason: string }>;
  attestation: string;
  invalid: Array<{ line: string; reason: string }>;
  lines: Array<{ address: string; phone: string | null; name: string | null }>;
}

/**
 * Bringing addresses in by hand: a pasted list or a CSV, one address per line,
 * optional phone, optional name. Nothing is written until the preview has been
 * read, and every address created also writes its consent row with the import
 * batch as the source.
 */
export function AddressImportForm({ accountId, initialChannel = 'email' }: { accountId: string; initialChannel?: 'email' | 'sms' }) {
  const router = useRouter();
  const [channel, setChannel] = useState<'email' | 'sms'>(initialChannel);
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<{ created: number; duplicates: number; invalid: number; optedOut?: number } | null>(null);
  const [attested, setAttested] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const call = async (label: 'preview' | 'commit') => {
    setBusy(label);
    setError(null);
    try {
      const path = `/api/accounts/${accountId}/addresses/import${label === 'preview' ? '/preview' : ''}`;
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ channel, text, attested: label === 'commit' ? attested : undefined }),
      });
      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        const errorBody = payload as { error?: { message?: string } } | null;
        setError(errorBody?.error?.message ?? `HTTP ${response.status}`);
        return;
      }
      if (label === 'preview') {
        setPreview(payload as unknown as Preview);
        setResult(null);
      } else {
        setResult(payload as unknown as { created: number; duplicates: number; invalid: number; optedOut?: number });
        setAttested(false);
        setPreview(null);
        router.refresh();
      }
    } catch {
      setError('تعذّر الوصول إلى الخادم');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 md:grid-cols-3">
        <label className="text-[11px] text-[color:var(--color-muted)]">
          القناة
          <select className={input} value={channel} onChange={(event) => setChannel(event.target.value as 'email' | 'sms')}>
            <option value="email">بريد</option>
            <option value="sms">SMS</option>
          </select>
        </label>
        <p className="text-[11px] text-[color:var(--color-muted)] md:col-span-2">
          {channel === 'sms'
            ? 'سطر لكل رقم: الرقم بصيغة E.164، ثم الاسم اختياريًا — بفاصلة أو فاصلة منقوطة. اللصق وملف CSV سواء.'
            : 'سطر لكل عنوان: العنوان، ثم الجوال اختياريًا، ثم الاسم اختياريًا — بفاصلة أو فاصلة منقوطة. اللصق وملف CSV سواء.'}
        </p>
      </div>
      <textarea
        className={`${input} min-h-[140px]`}
        dir="ltr"
        placeholder={channel === 'sms' ? '+966500003333,منى\n+966500001111' : 'mona@example.com,966500003333,منى\nali@example.com'}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="button" variant="outline" disabled={busy !== null || text.trim().length < 3} onClick={() => void call('preview')}>
          {busy === 'preview' ? 'جارٍ الحساب…' : 'اعرض ما سيُضاف'}
        </Button>
        <Button
          size="sm"
          type="button"
          disabled={busy !== null || !preview || preview.wouldCreate === 0 || !attested}
          onClick={() => void call('commit')}
        >
          {busy === 'commit' ? 'جارٍ الإضافة…' : `أضف ${preview?.wouldCreate ?? 0} عنوانًا مع موافقتها`}
        </Button>
      </div>

      {preview ? (
        <div className="rounded-[8px] border border-[color:var(--color-line)] p-2 text-[12px]">
          <p>
            سيُضاف: <strong>{preview.wouldCreate}</strong> · مكرر: {preview.duplicates.length} · غير صالح:{' '}
            {preview.invalid.length}
            {preview.optedOut && preview.optedOut.length > 0 ? ` · طلب إيقاف: ${preview.optedOut.length}` : ''}
          </p>
          <label className="mt-2 flex items-start gap-2 rounded-[6px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] p-2 text-[11px]">
            <input type="checkbox" checked={attested} onChange={(event) => setAttested(event.target.checked)} />
            <span>{preview.attestation}</span>
          </label>
          <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">
            الإقرار يُسجَّل باسمك مع تاريخه على الدفعة {preview.batchId}. سطر الموافقة يقول «إقرار مشغّل» لا «موافقة
            الشخص».
          </p>
          {preview.optedOut && preview.optedOut.length > 0 ? (
            <div className="mt-1 text-[11px] text-[color:var(--color-danger)]">
              لم يُضف بسبب طلب إيقاف: {preview.optedOut.map((entry) => entry.address).join(' · ')}
            </div>
          ) : null}
          <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">
            كل عنوان يُضاف معه سطر موافقة مصدره «استيراد» ومرجعه دفعة {preview.batchId}؛ لا عنوان بلا موافقة مسجَّلة.
          </p>
          {preview.lines.length > 0 ? (
            <ul className="mt-2 max-h-40 overflow-y-auto text-[11px]">
              {preview.lines.map((line) => (
                <li key={line.address} dir="ltr">
                  {line.address} {line.phone ? `· ${line.phone}` : ''} {line.name ? `· ${line.name}` : ''}
                </li>
              ))}
            </ul>
          ) : null}
          {preview.duplicates.length > 0 ? (
            <div className="mt-2 text-[11px] text-[color:var(--color-muted)]">
              مكرر: {preview.duplicates.map((entry) => `${entry.address} (${entry.reason})`).join(' · ')}
            </div>
          ) : null}
          {preview.invalid.length > 0 ? (
            <div className="mt-1 text-[11px] text-[color:var(--color-danger)]">
              لم يُقرأ: {preview.invalid.map((entry) => `${entry.line} (${entry.reason})`).join(' · ')}
            </div>
          ) : null}
        </div>
      ) : null}

      {result ? (
        <p className="text-[11px] text-[color:var(--color-ok)]">
          أُضيف {result.created} عنوانًا بإقرار مشغّل · مكرر {result.duplicates} · غير صالح {result.invalid}
          {result.optedOut ? ` · طلب إيقاف ${result.optedOut}` : ''}
        </p>
      ) : null}
    </div>
  );
}

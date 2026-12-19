'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

const field = 'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';

/** Add a file to the creative library once, so ads pick it instead of re-uploading. */
export function AssetUploadForm({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        إضافة ملف للمكتبة
      </Button>
    );
  }

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!dataUrl) {
          setError('اختر ملفاً أولاً');
          return;
        }
        setBusy(true);
        setError(null);
        try {
          const response = await fetch(`/api/accounts/${accountId}/creative-assets`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: name || undefined, dataUrl }),
          });
          if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
            setError(payload?.error?.message ?? `HTTP ${response.status}`);
            return;
          }
          setOpen(false);
          setName('');
          setDataUrl(null);
          router.refresh();
        } catch {
          setError('تعذّر الوصول للخادم');
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
        الاسم
        <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="صورة عرض الصيف" />
      </label>
      <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
        الملف (حتى 1.5 ميجابايت)
        <input
          className={field}
          type="file"
          accept="image/*,video/*"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) {
              setDataUrl(null);
              return;
            }
            if (file.size > 1_500_000) {
              setError('الملف أكبر من 1.5 ميجابايت');
              return;
            }
            const reader = new FileReader();
            reader.onload = () => {
              setDataUrl(String(reader.result));
              setError(null);
            };
            reader.readAsDataURL(file);
          }}
        />
      </label>
      <Button size="sm" type="submit" disabled={busy}>
        {busy ? '...' : 'حفظ في المكتبة'}
      </Button>
      <Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
        إلغاء
      </Button>
      {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
    </form>
  );
}

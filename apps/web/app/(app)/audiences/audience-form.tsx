'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Creates an internal audience definition. It stays local: a draft with no size
 * until something measures one, and it is never uploaded to TikTok from here.
 */
export function AudienceForm({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'custom' | 'lookalike' | 'exclusion'>('custom');
  const [excluded, setExcluded] = useState(false);
  const [countries, setCountries] = useState('SA');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="flex flex-wrap items-end gap-2 border-b border-[color:var(--color-line)] p-4"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
          const definition: Record<string, unknown> = {};
          const list = countries
            .split(',')
            .map((value) => value.trim().toUpperCase())
            .filter((value) => value.length === 2);
          if (list.length > 0) definition.countries = list;

          const response = await fetch(`/api/accounts/${accountId}/audiences`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name, kind, excluded, definition }),
          });
          if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
            setError(payload?.error?.message ?? 'تعذّر إنشاء الجمهور');
            return;
          }
          setName('');
          setExcluded(false);
          router.refresh();
        } catch {
          setError('تعذّر الوصول للخادم');
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
        اسم الجمهور
        <input
          className="rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[12px] text-[color:var(--color-text)]"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          minLength={1}
          maxLength={160}
        />
      </label>
      <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
        النوع
        <select
          className="rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[12px] text-[color:var(--color-text)]"
          value={kind}
          onChange={(event) => setKind(event.target.value as 'custom' | 'lookalike' | 'exclusion')}
        >
          <option value="custom">مخصص</option>
          <option value="lookalike">مشابه</option>
          <option value="exclusion">استبعاد</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
        الدول
        <input
          className="w-28 rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[12px] text-[color:var(--color-text)]"
          value={countries}
          onChange={(event) => setCountries(event.target.value)}
          placeholder="SA, AE"
        />
      </label>
      <label className="flex items-center gap-2 pb-1 text-[11px] text-[color:var(--color-muted)]">
        <input type="checkbox" checked={excluded} onChange={(event) => setExcluded(event.target.checked)} />
        استبعاد داخلي (لا يُطبّق على تيك توك)
      </label>
      <Button type="submit" size="sm" disabled={busy}>
        {busy ? 'جارٍ الحفظ' : 'إنشاء جمهور داخلي'}
      </Button>
      <span className="text-[11px] text-[color:var(--color-muted)]">يُحفظ كمسودة محلية ولا يُرفع لتيك توك</span>
      {error ? <span className="w-full text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
    </form>
  );
}

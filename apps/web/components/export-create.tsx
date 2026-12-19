'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

export function ExportCreate({ account, segments }: { account: string; segments: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const [segmentId, setSegmentId] = useState(segments[0]?.id ?? '');
  const [platform, setPlatform] = useState('mock');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/accounts/${account}/audiences/exports`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ segmentId, platform, identifierKind: 'phone_sha256' }),
      });
      const payload = (await response.json().catch(() => null)) as { id?: string; error?: { message?: string } } | null;
      if (!response.ok || !payload?.id) {
        setError(payload?.error?.message ?? 'تعذّر إنشاء التصدير');
        return;
      }
      router.push(`/audiences/exports/${payload.id}`);
    } catch {
      setError('تعذّر الوصول للخادم');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px]">
      <select value={segmentId} onChange={(event) => setSegmentId(event.target.value)} className="rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1">
        {segments.map((segment) => (
          <option key={segment.id} value={segment.id}>{segment.name}</option>
        ))}
      </select>
      <select value={platform} onChange={(event) => setPlatform(event.target.value)} className="rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1">
        {['mock', 'tiktok', 'meta', 'google', 'snap'].map((value) => (
          <option key={value} value={value}>{value}</option>
        ))}
      </select>
      <Button size="sm" type="button" disabled={busy || !segmentId} onClick={() => void create()}>
        أنشئ تصديرًا
      </Button>
      {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
    </div>
  );
}

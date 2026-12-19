'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

export function ExportActions({ account, exportId, status }: { account: string; exportId: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function call(action: 'prepare' | 'push') {
    setBusy(action);
    setResult(null);
    try {
      const response = await fetch(`/api/accounts/${account}/audiences/exports/${exportId}/${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; code?: string; message?: string; includedCount?: number; memberCount?: number; error?: { message?: string } }
        | null;
      if (!response.ok) {
        setResult({ ok: false, text: payload?.error?.message ?? 'تعذّر الطلب' });
        return;
      }
      const body = payload as { ok?: boolean; code?: string; message?: string; includedCount?: number; memberCount?: number };
      if (body?.ok === false) {
        setResult({ ok: false, text: body.message ?? body.code ?? 'رُفض' });
      } else if (action === 'prepare') {
        setResult({ ok: true, text: `جُهّز: ${body.memberCount ?? 0} عضو، ${body.includedCount ?? 0} مضمون` });
      } else {
        setResult({ ok: true, text: 'رُفع الجمهور.' });
      }
      router.refresh();
    } catch {
      setResult({ ok: false, text: 'تعذّر الوصول للخادم' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" type="button" variant="outline" disabled={busy !== null} onClick={() => void call('prepare')}>
          {busy === 'prepare' ? 'جارٍ التجهيز…' : 'جهّز الأعضاء'}
        </Button>
        <Button size="sm" type="button" disabled={busy !== null || status === 'draft'} onClick={() => void call('push')}>
          {busy === 'push' ? 'جارٍ الرفع…' : 'أرسل للمنصة'}
        </Button>
        <span className="text-[10px] text-[color:var(--color-muted)]">
          الرفع يحتاج منصة مربوطة؛ لو مش مربوطة، التصدير يفضل «جاهز» ويقول السبب.
        </span>
      </div>
      {result ? (
        <span className={`text-[11px] ${result.ok ? 'text-[color:var(--color-muted)]' : 'text-[color:var(--color-danger)]'}`}>{result.text}</span>
      ) : null}
    </div>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

export function ConnectionActions({ account, platform, status }: { account: string; platform: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [token, setToken] = useState('');
  const [showSave, setShowSave] = useState(false);

  async function call(path: string, body?: Record<string, unknown>) {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch(`/api/accounts/${account}/connections/${platform}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; status?: string; code?: string; message?: string; error?: { message?: string } }
        | null;
      if (!response.ok) {
        setResult({ ok: false, text: payload?.error?.message ?? 'تعذّر الطلب' });
        return;
      }
      const body2 = payload as { ok?: boolean; status?: string; code?: string; message?: string } | null;
      setResult({
        ok: body2?.ok !== false,
        text: body2?.message ?? (body2?.ok === false ? (body2?.code ?? 'رُفض') : `الحالة الآن: ${body2?.status ?? '—'}`),
      });
      router.refresh();
    } catch {
      setResult({ ok: false, text: 'تعذّر الوصول للخادم' });
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setResult(null);
    try {
      // No body and no content-type: an empty JSON body on a DELETE is refused
      // before the route runs, and this call has nothing to send.
      const response = await fetch(`/api/accounts/${account}/connections/${platform}`, { method: "DELETE" });
      const payload = (await response.json().catch(() => null)) as
        | { status?: string; message?: string; error?: { message?: string } }
        | null;
      if (!response.ok) {
        setResult({ ok: false, text: payload?.error?.message ?? "تعذّر الفصل" });
        return;
      }
      const state = payload?.status === "unconfigured" || !payload?.status ? "غير مربوط" : payload.status;
      setResult({ ok: true, text: `اتفصل. الحالة الآن: ${state}` });
      router.refresh();
    } catch {
      setResult({ ok: false, text: "تعذّر الوصول للخادم" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" type="button" disabled={busy} onClick={() => void call('/verify')}>
          تحقق الآن
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setShowSave((value) => !value)}>
          {showSave ? 'إغلاق' : 'اربط'}
        </Button>
        {status !== 'unconfigured' ? (
          <Button size="sm" variant="ghost" type="button" disabled={busy} onClick={() => void disconnect()}>
            افصل
          </Button>
        ) : null}
      </div>
      {showSave ? (
        <div className="flex items-center gap-2">
          <input
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={platform === 'mock' ? 'التوكن اختياري للحساب التجريبي' : 'التوكن (يُحفظ في الخزنة)'}
            className="w-48 rounded-[6px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[11px]"
          />
          <Button
            size="sm"
            type="button"
            // The mock needs no credential: disabling its save until a token is
            // typed would refuse the thing its own sentence invites.
            disabled={busy || (!token && platform !== 'mock')}
            onClick={() => void call('', token ? { token } : { externalAccountId: `${platform}-account` })}
          >
            احفظ
          </Button>
        </div>
      ) : null}
      {result ? (
        <span className={`text-[10px] ${result.ok ? 'text-[color:var(--color-muted)]' : 'text-[color:var(--color-danger)]'}`}>{result.text}</span>
      ) : null}
    </div>
  );
}

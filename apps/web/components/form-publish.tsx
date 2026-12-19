'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

export function FormPublish({ account, formId, status, publicKey }: { account: string; formId: string; status: string; publicKey: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/accounts/${account}/forms/${formId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: status === 'live' ? 'paused' : 'live' }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(payload?.error?.message ?? 'تعذّر التغيير');
        return;
      }
      router.refresh();
    } catch {
      setError('تعذّر الوصول للخادم');
    } finally {
      setBusy(false);
    }
  }

  const link = typeof window === 'undefined' ? `/f/${publicKey}` : `${window.location.origin}/f/${publicKey}`;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" type="button" disabled={busy} onClick={() => void toggle()}>
          {status === 'live' ? 'أوقف النموذج' : 'انشر النموذج'}
        </Button>
        <Button
          size="sm"
          type="button"
          variant="outline"
          onClick={() => {
            void navigator.clipboard?.writeText(link);
            setCopied(true);
          }}
        >
          {copied ? 'اتنسخ' : 'انسخ اللينك'}
        </Button>
        <span className="text-[10px] text-[color:var(--color-muted)]">/f/{publicKey.slice(0, 10)}…</span>
      </div>
      <p className="text-[11px] text-[color:var(--color-muted)]">
        النموذج الموقوف لا يستقبل إرسالًا، ويجيب من يحاول بنفس شكل الرفض بلا تفاصيل.
      </p>
      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}
    </div>
  );
}

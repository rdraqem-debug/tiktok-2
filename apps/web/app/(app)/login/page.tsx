'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('demo@raqeem.sa');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="mx-auto mt-16 w-full max-w-sm rounded-[13px] border border-[color:var(--color-line)] bg-[color:var(--color-surface)] p-6">
      <h1 className="text-lg font-semibold">دخول رقيم</h1>
      <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">
        حساب تجريبي: البيانات مزروعة، والكتابة على تيك توك مقفولة في المرحلة الأولى.
      </p>
      <form
        className="mt-5 flex flex-col gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError(null);
          let response: Response;
          try {
            response = await fetch('/api/auth/login', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ email, password }),
            });
          } catch {
            setBusy(false);
            setError('تعذر الوصول للخادم، تحقق من الاتصال وحاول مرة أخرى');
            return;
          }
          setBusy(false);
          if (response.ok) {
            router.replace('/');
            router.refresh();
            return;
          }
          // A dependency failure must never read as a wrong password.
          if (response.status === 401) {
            setError('البريد أو كلمة المرور غير صحيحة');
            return;
          }
          if (response.status >= 500) {
            setError('خدمة الدخول غير متاحة الآن، حاول بعد قليل');
            return;
          }
          const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
          setError(payload?.error?.message ?? 'فشل الدخول');
        }}
      >
        <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
          البريد
          <input
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="tabular h-9 rounded-[10px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-3 text-[13px] text-[color:var(--color-ink)]"
          />
        </label>
        <label className="flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]">
          كلمة المرور
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="tabular h-9 rounded-[10px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-3 text-[13px] text-[color:var(--color-ink)]"
          />
        </label>
        <Button type="submit" disabled={busy}>
          {busy ? '...' : 'دخول'}
        </Button>
        {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}
      </form>
    </div>
  );
}

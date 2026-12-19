'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/**
 * The header used to say "تبديل الحساب" and only link to /login, which left the
 * session cookie in place: the account never changed. This posts the API's own
 * logout, which clears the cookie, and then lands on the sign-in page.
 */
export function SignOut() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await fetch('/api/auth/logout', { method: 'POST' });
        } catch {
          // A dead API still has to get the browser off the signed-in screen.
        } finally {
          router.replace('/login');
          router.refresh();
        }
      }}
      className="text-[11px] text-[color:var(--color-muted)] hover:text-[color:var(--color-ink)] disabled:opacity-50"
    >
      {busy ? '...' : 'تسجيل الخروج'}
    </button>
  );
}

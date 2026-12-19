import Link from 'next/link';
import { sessionStatus } from '@/lib/api';

/**
 * Shown when the API refuses the session. Without it every page renders empty
 * and the portal looks like a read-only shell instead of an expired login.
 */
export async function SessionNotice() {
  const state = await sessionStatus();
  if (state !== 'expired') return null;

  return (
    <div className="mb-3 rounded-[10px] border border-[#7f1d1d] bg-[#3a1414] px-4 py-2 text-[12px] text-[#fca5a5]">
      <span className="font-semibold">انتهت الجلسة.</span> الصفحات تظهر فارغة لأن الجلسة لم تعد صالحة.{' '}
      <Link href="/login" className="underline">
        سجّل الدخول من جديد
      </Link>
      .
    </div>
  );
}

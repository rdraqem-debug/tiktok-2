'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Runs an employee now instead of waiting for the schedule.
 *
 * The API only enqueues the job; the worker picks it up, so the button reports
 * the run id and the reload shows the new run in "آخر جولة" once it finishes.
 */
export function AgentRunButton({ accountId, employeeId }: { accountId: string; employeeId: string }) {
  const router = useRouter();
  const [task, setTask] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/accounts/${accountId}/agents/${employeeId}/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(task.trim() ? { task: task.trim() } : {}),
      });
      const payload = (await response.json().catch(() => null)) as
        | { jobId?: string; runRef?: string; error?: { message?: string } }
        | null;
      if (!response.ok) {
        setError(payload?.error?.message ?? 'تعذّر التشغيل');
        return;
      }
      setNotice(`أُرسل — ${payload?.runRef ?? payload?.jobId ?? 'قيد التنفيذ'}`);
      setTask('');
      router.refresh();
    } catch {
      setError('تعذّر الوصول للخادم');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <input
        aria-label="مهمة اختيارية"
        placeholder="مهمة اختيارية"
        className="w-40 rounded-[10px] border border-[color:var(--color-line)] bg-transparent px-2 py-1 text-[11px]"
        value={task}
        onChange={(event) => setTask(event.target.value)}
        maxLength={200}
      />
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void run()}>
        شغّل الآن
      </Button>
      {notice ? <span className="text-[10px] text-[color:var(--color-muted)]">{notice}</span> : null}
      {error ? <span className="text-[10px] text-[color:var(--color-danger)]">{error}</span> : null}
    </div>
  );
}

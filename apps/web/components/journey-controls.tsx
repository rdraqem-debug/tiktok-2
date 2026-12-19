'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { TickResult } from '@/lib/types';

/**
 * The three things a person needs on a journey that is running: stop it, see
 * what a tick would do, and make it tick now. The pause is one row and the
 * engine re-reads it before every send, so it stops the next message.
 */
export function JourneyControls({
  accountId,
  journeyId,
  status,
}: {
  accountId: string;
  journeyId: string;
  status: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<TickResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const call = async (label: string, path: string, body: Record<string, unknown>) => {
    setBusy(label);
    setError(null);
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        const errorBody = payload as { error?: { message?: string } } | null;
        setError(errorBody?.error?.message ?? `HTTP ${response.status}`);
        return;
      }
      if (label === 'tick' || label === 'preview') setResult(payload as unknown as TickResult);
      router.refresh();
    } catch {
      setError('تعذّر الوصول إلى الخادم');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy !== null}
          onClick={() => void call('preview', `/api/accounts/${accountId}/journeys/tick`, { dryRun: true, runLimit: 50 })}
        >
          معاينة بلا إرسال (dry run)
        </Button>
        <Button
          size="sm"
          disabled={busy !== null || status !== 'active'}
          onClick={() => void call('tick', `/api/accounts/${accountId}/journeys/tick`, { runLimit: 50 })}
        >
          شغّل دورة الآن
        </Button>
        {status === 'active' ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => void call('pause', `/api/accounts/${accountId}/journeys/${journeyId}/status`, { status: 'paused' })}
          >
            إيقاف مؤقت
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={busy !== null}
            onClick={() => void call('activate', `/api/accounts/${accountId}/journeys/${journeyId}/status`, { status: 'active' })}
          >
            تشغيل
          </Button>
        )}
      </div>
      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}
      {result ? (
        <div className="rounded-[8px] border border-[color:var(--color-line)] p-2 text-[11px] text-[color:var(--color-muted)]">
          <p>
            مُشغِّلات مقروءة {result.triggersConsumed} · دخلوا {result.entered} · استُعيدوا {result.recovered} · أُرسل{' '}
            {result.sent} · رُفض {result.refused} · في انتظار {result.waiting} · انتهوا {result.completed} · موقوف{' '}
            {result.paused} · بلغ السقف {result.capped}
          </p>
          {result.previews.length > 0 ? (
            <ul className="mt-1 list-disc pr-4">
              {result.previews.slice(0, 20).map((preview, index) => (
                <li key={index}>
                  {String(preview.contactKey ?? '')} — {String(preview.would ?? '')}
                  {preview.template ? ` · قالب ${String(preview.template)} (${String(preview.language ?? '')})` : ''}
                  {preview.body ? ` · «${String(preview.body)}»` : ''}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

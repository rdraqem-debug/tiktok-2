'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';

const PRESETS = [
  { label: '٧ أيام', days: 7 },
  { label: '١٤ يوم', days: 14 },
  { label: '٣٠ يوم', days: 30 },
  { label: '٩٠ يوم', days: 90 },
];

function isoDay(offsetDays: number): string {
  const now = new Date();
  const stamp = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(stamp - offsetDays * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The range lives in the URL, so a view can be linked, reloaded and exported
 * without the page and the file ever disagreeing about the period.
 */
export function RangePicker({ from, to }: { from: string; to: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);

  const apply = (nextFrom: string, nextTo: string): void => {
    const search = new URLSearchParams(params.toString());
    search.set('from', nextFrom);
    search.set('to', nextTo);
    router.push(`/analytics?${search.toString()}`);
  };

  const preset = (days: number): void => {
    const nextTo = isoDay(0);
    const nextFrom = isoDay(days - 1);
    setDraftFrom(nextFrom);
    setDraftTo(nextTo);
    apply(nextFrom, nextTo);
  };

  const active = (days: number): boolean => from === isoDay(days - 1) && to === isoDay(0);

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex overflow-hidden rounded-[10px] border border-[color:var(--color-line)]">
        {PRESETS.map((presetItem) => (
          <button
            key={presetItem.days}
            type="button"
            onClick={() => preset(presetItem.days)}
            className={
              active(presetItem.days)
                ? 'bg-[color:var(--color-accent)] px-3 py-1.5 text-[11px] font-medium text-[color:var(--color-accent-ink)]'
                : 'px-3 py-1.5 text-[11px] text-[color:var(--color-ink)] hover:bg-[color:var(--color-surface-2)]'
            }
          >
            {presetItem.label}
          </button>
        ))}
      </div>

      <label className="flex items-center gap-1 text-[11px] text-[color:var(--color-muted)]">
        من
        <input
          type="date"
          value={draftFrom}
          onChange={(event) => setDraftFrom(event.target.value)}
          className="tabular rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1 text-[11px] text-[color:var(--color-ink)]"
        />
      </label>
      <label className="flex items-center gap-1 text-[11px] text-[color:var(--color-muted)]">
        إلى
        <input
          type="date"
          value={draftTo}
          onChange={(event) => setDraftTo(event.target.value)}
          className="tabular rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1 text-[11px] text-[color:var(--color-ink)]"
        />
      </label>
      <button
        type="button"
        onClick={() => apply(draftFrom, draftTo)}
        className="rounded-[8px] bg-[color:var(--color-surface-2)] px-3 py-1.5 text-[11px] font-medium hover:bg-[color:var(--color-line)]"
      >
        تطبيق
      </button>
    </div>
  );
}

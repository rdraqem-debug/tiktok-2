'use client';

import type { RefusalView } from '@/lib/refusals';

/** Stays on the screen until the operator does something, unlike a toast. */
export function RefusalBlock({ refusal }: { refusal: RefusalView }) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-1 rounded-[8px] border border-[color:var(--color-danger)] bg-[color:var(--color-surface-2)] px-3 py-2"
    >
      <div className="flex items-center gap-2">
        <span className="text-[12px] font-medium text-[color:var(--color-danger)]">{refusal.title}</span>
        <span className="tabular rounded-[4px] border border-[color:var(--color-line)] px-1 text-[10px] text-[color:var(--color-muted)]">
          {refusal.code}
        </span>
      </div>
      <p className="text-[11px]">{refusal.detail}</p>
      {refusal.fix ? (
        <p className="text-[11px] text-[color:var(--color-muted)]">ما يصلحه: {refusal.fix}</p>
      ) : null}
    </div>
  );
}

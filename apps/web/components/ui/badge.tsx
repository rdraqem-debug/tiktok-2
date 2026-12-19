import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
  {
    variants: {
      tone: {
        neutral: 'bg-[color:var(--color-surface-2)] text-[color:var(--color-muted)]',
        pending: 'bg-[#3a2c12] text-[color:var(--color-warn)]',
        approved: 'bg-[#12352a] text-[color:var(--color-ok)]',
        rejected: 'bg-[#3a1520] text-[color:var(--color-danger)]',
        executed: 'bg-[#0f3336] text-[color:var(--color-accent)]',
        failed: 'bg-[#3a1520] text-[color:var(--color-danger)]',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

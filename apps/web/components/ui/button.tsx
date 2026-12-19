import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-[10px] text-[12px] font-medium transition-colors disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-[color:var(--color-accent)] text-[color:var(--color-accent-ink)] hover:brightness-95',
        outline:
          'border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] text-[color:var(--color-ink)] hover:border-[color:var(--color-accent)]',
        ghost: 'text-[color:var(--color-muted)] hover:text-[color:var(--color-ink)]',
      },
      size: {
        default: 'h-9 px-4',
        sm: 'h-8 px-3 text-[11px]',
        icon: 'h-8 w-8',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { buttonVariants };

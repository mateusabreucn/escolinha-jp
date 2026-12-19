import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * shadcn/ui `card` (CLI 4.24.1), restyled: a hairline border and the 8 px radius, no shadow.
 * Dialogs and panels use the 12 px radius (`rounded-lg`), passed through `className`.
 */
export function Card({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="card"
      className={cn('rounded-md border border-border bg-background p-4', className)}
      {...props}
    />
  );
}

export function CardTitle({ className, ...props }: ComponentProps<'h2'>) {
  return (
    <h2 data-slot="card-title" className={cn('text-lg font-semibold', className)} {...props} />
  );
}

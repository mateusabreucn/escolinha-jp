import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type BadgeStatus = 'active' | 'inactive' | 'invited' | 'attention' | 'info' | 'danger';

const styles: Record<BadgeStatus, string> = {
  active: 'border-success text-success',
  inactive: 'border-border bg-muted text-muted-foreground',
  invited: 'border-border bg-muted text-muted-foreground',
  attention: 'border-accent bg-accent text-accent-foreground',
  info: 'border-primary text-primary',
  danger: 'border-danger text-danger',
};

/**
 * The status of a row ("Ativo", "Convidado", "Inativo") as a small pill: an outline for active, a
 * muted fill for inactive and invited, an accent fill for what waits on someone (`attention`), a
 * primary outline for work in progress (`info`) and a danger outline for a refusal or a problem. The text is the meaning; the style only supports it, so
 * pass the pt-BR label as `children` and never rely on the colour alone.
 */
export function StatusBadge({
  status,
  children,
  className,
}: {
  status: BadgeStatus;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        styles[status],
        className,
      )}
    >
      {children}
    </span>
  );
}

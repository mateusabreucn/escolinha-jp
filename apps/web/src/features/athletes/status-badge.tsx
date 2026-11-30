import { athleteStatusLabels, type AthleteStatus } from '@escolinha/shared';
import { cn } from '@/lib/utils';

const badgeClass: Record<AthleteStatus, string> = {
  active: 'border-success text-success',
  on_leave: 'border-accent bg-accent text-accent-foreground',
  inactive: 'border-border text-muted-foreground',
};

/** The status in words (never colour alone). */
export function StatusBadge({ status }: { status: AthleteStatus }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium',
        badgeClass[status],
      )}
    >
      {athleteStatusLabels[status]}
    </span>
  );
}

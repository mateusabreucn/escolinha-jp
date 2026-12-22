import { athleteStatusLabels, type AthleteStatus } from '@escolinha/shared';
import { StatusBadge as Badge, type BadgeStatus } from '@/components/ui/status-badge';

const badgeStatus: Record<AthleteStatus, BadgeStatus> = {
  active: 'active',
  on_leave: 'attention',
  inactive: 'inactive',
};

/** The status in words (never colour alone). */
export function StatusBadge({ status }: { status: AthleteStatus }) {
  return <Badge status={badgeStatus[status]}>{athleteStatusLabels[status]}</Badge>;
}

import { StatusBadge as Badge, type BadgeStatus } from '@/components/ui/status-badge';
import { statusLabels, type EnrollmentStatus } from './labels';

const badgeStatus: Record<EnrollmentStatus, BadgeStatus> = {
  pending: 'attention',
  in_review: 'info',
  approved: 'active',
  rejected: 'danger',
};

/** The status in words (never colour alone). */
export function StatusBadge({ status }: { status: EnrollmentStatus }) {
  return <Badge status={badgeStatus[status]}>{statusLabels[status]}</Badge>;
}

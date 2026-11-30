import type { EnrollmentSummary } from '@escolinha/api-client';
import { Link } from 'react-router';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatSubmittedDate, statusLabels, type EnrollmentStatus } from './labels';

const badgeClass: Record<EnrollmentStatus, string> = {
  pending: 'border-accent bg-accent text-accent-foreground',
  in_review: 'border-primary text-primary',
  approved: 'border-success text-success',
  rejected: 'border-danger text-danger',
};

/** The status in words (never colour alone). */
export function StatusBadge({ status }: { status: EnrollmentStatus }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium',
        badgeClass[status],
      )}
    >
      {statusLabels[status]}
    </span>
  );
}

/** One enrollment of the queue as a card; the whole name is the link to the detail. */
export function EnrollmentCard({
  enrollment,
  modalityNames,
}: {
  enrollment: EnrollmentSummary;
  /** The names of `enrollment.modalityIds`, from the catalog; null while it is not loaded. */
  modalityNames: string[] | null;
}) {
  return (
    <li aria-label={enrollment.athleteName}>
      <Card className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <Link
            to={`/inscricoes/${enrollment.id}`}
            className="flex min-h-11 min-w-0 items-center break-words font-semibold text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {enrollment.athleteName}
          </Link>
          <StatusBadge status={enrollment.status} />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span>{enrollment.protocol}</span>
          <span>{formatSubmittedDate(enrollment.submittedAt)}</span>
          {enrollment.possibleDuplicate && (
            <span className="rounded-full border border-accent bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
              Possível duplicata
            </span>
          )}
        </div>
        {enrollment.modalityIds.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sem modalidade escolhida</p>
        ) : (
          modalityNames !== null &&
          modalityNames.length > 0 && (
            <p className="text-sm break-words">{modalityNames.join(', ')}</p>
          )
        )}
      </Card>
    </li>
  );
}

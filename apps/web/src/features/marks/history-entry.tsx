import {
  deleteApiFeedbackByFeedbackIdItemsByItemIdSetsBySetNumberReviewMutation,
  type CompetitionMarkEntry,
  type PersonalMarkEntry,
  type TrainingMarkEntry,
} from '@escolinha/api-client';
import {
  formatMark,
  resultPhaseLabels,
  trainingMarkReviewActionLabels,
  type TrainingMarkReviewAction,
} from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { Badge } from '@/features/groups/ui-parts';
import { cn } from '@/lib/utils';
import { ACTION_ERROR, markErrorMessage } from './labels';
import { MarkDetails } from './mark-details';
import { MarkDialog } from './mark-dialog';
import { useInvalidateMarks } from './mark-queries';
import { RemoveMarkDialog } from './remove-mark-dialog';
import { ReviewDialog, reviewPath } from './review-dialog';

export type MarkEntry = CompetitionMarkEntry | PersonalMarkEntry | TrainingMarkEntry;

export const entryKey = (entry: MarkEntry): string => {
  if (entry.source === 'competition_result') return entry.resultId;
  if (entry.source === 'personal_mark') return entry.personalMarkId;
  return `${entry.feedbackId}-${entry.itemId}-${entry.setNumber}`;
};

function PersonalActions({ athleteId, row }: { athleteId: string; row: PersonalMarkEntry }) {
  const [open, setOpen] = useState<'edit' | 'remove' | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => setOpen('edit')}>
          Editar
        </Button>
        <Button type="button" variant="secondary" onClick={() => setOpen('remove')}>
          Excluir
        </Button>
      </div>
      {open === 'edit' && <MarkDialog athleteId={athleteId} row={row} onClose={close} />}
      {open === 'remove' && <RemoveMarkDialog row={row} onClose={close} />}
    </>
  );
}

function ReviewActions({ row }: { row: TrainingMarkEntry }) {
  const invalidate = useInvalidateMarks();
  const [action, setAction] = useState<TrainingMarkReviewAction | null>(null);
  const undo = useMutation({
    ...deleteApiFeedbackByFeedbackIdItemsByItemIdSetsBySetNumberReviewMutation(),
    onSettled: invalidate,
    onError: (error) => toast.error(markErrorMessage(error, ACTION_ERROR)),
  });
  const open = (next: TrainingMarkReviewAction) => (
    <Button type="button" variant="secondary" onClick={() => setAction(next)}>
      {trainingMarkReviewActionLabels[next]}
    </Button>
  );
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {row.reviewState !== 'excluded' && open('exclude')}
        {open('correct')}
        {row.reviewState !== 'counted' && (
          <Button
            type="button"
            variant="secondary"
            disabled={undo.isPending}
            onClick={() => undo.mutate({ path: reviewPath(row) })}
          >
            Desfazer
          </Button>
        )}
      </div>
      {action && <ReviewDialog row={row} action={action} onClose={() => setAction(null)} />}
    </>
  );
}

/** One mark of the history. What it can be done with follows the API's flags. */
export function HistoryEntry({ athleteId, entry }: { athleteId: string; entry: MarkEntry }) {
  return (
    <li
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3',
        !entry.countsForRecords && 'border-dashed bg-muted',
      )}
    >
      <p
        className={cn('text-lg font-semibold', !entry.countsForRecords && 'text-muted-foreground')}
      >
        {formatMark(entry.value, entry.discipline.measurement)}
      </p>
      <MarkDetails mark={entry} measurement={entry.discipline.measurement} />
      {entry.source === 'competition_result' && (
        <p className="text-sm text-muted-foreground">{resultPhaseLabels[entry.phase]}</p>
      )}
      {entry.source === 'personal_mark' && entry.position !== null && (
        <p className="text-sm text-muted-foreground">{entry.position}º lugar</p>
      )}
      {!entry.countsForRecords && (
        <div>
          <Badge>Não conta nos recordes</Badge>
        </div>
      )}
      {entry.source === 'training' && (
        <>
          {entry.corrected && <p className="text-sm">Marcado pelo atleta: {entry.typedMark}</p>}
          {entry.reason && <p className="break-words text-sm">Motivo: {entry.reason}</p>}
          {entry.reviewState === 'lapsed' && (
            <p className="text-sm font-medium">Marca alterada pelo atleta depois da revisão</p>
          )}
          {entry.canReview && <ReviewActions row={entry} />}
        </>
      )}
      {entry.source === 'personal_mark' && entry.canEdit && (
        <PersonalActions athleteId={athleteId} row={entry} />
      )}
    </li>
  );
}

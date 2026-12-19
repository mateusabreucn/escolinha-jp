import {
  getApiTrainingsByIdAssignmentsOptions,
  type Assignment,
  type Training,
} from '@escolinha/api-client';
import type { Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { LoadingNote, RetryNote, StatusNote } from '@/features/groups/ui-parts';
import { formatDay } from '@/lib/format-day';
import { AssignDialog } from './assign-dialog';
import {
  SCHEDULED_LIST_ERROR,
  SCHEDULED_TITLE,
  locationName,
  timeRange,
} from './assignment-labels';
import { TargetLabel } from './target-label';

const linkClass =
  'flex min-h-11 items-center text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/** "Atribuir" on a training: opens the dialog and confirms what was scheduled. */
export function AssignTraining({
  actor,
  training,
  variant,
}: {
  actor: Actor;
  training: Training;
  /** `secondary` where the screen already has its primary action (the editor's "Salvar"). */
  variant: 'primary' | 'secondary';
}) {
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<Assignment | null>(null);

  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        type="button"
        variant={variant}
        onClick={() => {
          setCreated(null);
          setOpen(true);
        }}
      >
        <CalendarPlus aria-hidden className="size-4" />
        Atribuir
      </Button>
      {created && (
        <div className="flex flex-wrap items-center gap-x-4">
          <StatusNote>Treino atribuído.</StatusNote>
          <Link to={`/atribuicoes/${created.id}`} className={linkClass}>
            Abrir o treino agendado
          </Link>
        </div>
      )}
      {open && (
        <AssignDialog
          actor={actor}
          trainingId={training.id}
          trainingTitle={training.title}
          onClose={() => setOpen(false)}
          onCreated={(assignment) => {
            setCreated(assignment);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

/** The dates this training was given, among those the actor manages (the API filters them). */
export function ScheduledList({ trainingId }: { trainingId: string }) {
  const headingId = useId();
  const query = useQuery({
    ...getApiTrainingsByIdAssignmentsOptions({ path: { id: trainingId } }),
    retry: false,
  });

  let body: ReactNode;
  if (query.isPending) {
    body = <LoadingNote />;
  } else if (query.isError) {
    body = <RetryNote message={SCHEDULED_LIST_ERROR} onRetry={() => void query.refetch()} />;
  } else if (query.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">Este treino ainda não foi agendado.</p>;
  } else {
    body = (
      <ul aria-labelledby={headingId} className="flex flex-col gap-2">
        {query.data.map((assignment) => (
          <li key={assignment.id}>
            <Link
              to={`/atribuicoes/${assignment.id}`}
              className="flex min-h-11 flex-col gap-1 rounded-lg border border-border p-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="font-semibold text-primary">
                {formatDay(assignment.date)} · {timeRange(assignment)}
              </span>
              <TargetLabel target={assignment.target} />
              <span className="break-words text-muted-foreground">{locationName(assignment)}</span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-lg font-semibold">
        {SCHEDULED_TITLE}
      </h2>
      {body}
    </section>
  );
}

import { getApiTrainingsByIdOptions, type Training } from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { NO_ACCESS, TRAINING_ERROR } from './labels';
import { AssignTraining, ScheduledList } from './training-assignments';
import { TrainingEditor } from './training-editor';
import { TrainingReadOnly } from './training-read-only';

function Loading() {
  return (
    <p role="status" className="text-sm text-muted-foreground">
      Carregando…
    </p>
  );
}

function BackLink() {
  return (
    <Link
      to="/treinos"
      className="flex min-h-11 items-center text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      Voltar aos treinos
    </Link>
  );
}

function Screen({ training, actor }: { training: Training; actor: Actor }) {
  const resource = { trainingId: training.id, ownerUserId: training.owner.userId };
  const canDuplicate = can(actor, 'trainings.duplicate', resource);
  const canUpdate = can(actor, 'trainings.update', resource);
  // Who has a week may schedule: any coach (a group of theirs or one athlete) and management.
  const schedules = can(actor, 'assignments.readWeek');
  const assign = schedules && (
    <AssignTraining
      key={training.id}
      actor={actor}
      training={training}
      variant={canUpdate ? 'secondary' : 'primary'}
    />
  );
  return (
    <>
      {canUpdate ? (
        <TrainingEditor
          key={training.id}
          training={training}
          canDuplicate={canDuplicate}
          canDelete={can(actor, 'trainings.delete', resource)}
          actions={assign}
        />
      ) : (
        <TrainingReadOnly training={training} canDuplicate={canDuplicate} actions={assign} />
      )}
      {schedules && <ScheduledList trainingId={training.id} />}
    </>
  );
}

/** `/treinos/:id`: the editor for the owner and management, a read-only view for other coaches. */
export function TrainingPage() {
  const { id = '' } = useParams();
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'trainings.list');
  const query = useQuery({
    ...getApiTrainingsByIdOptions({ path: { id } }),
    enabled: allowed,
    retry: false,
  });

  let body: ReactNode = null;
  if (status === 'loading' || (allowed && query.isPending)) {
    body = <Loading />;
  } else if (!allowed || readApiError(query.error)?.code === 'forbidden') {
    body = <p>{NO_ACCESS}</p>;
  } else if (query.isError) {
    const code = readApiError(query.error)?.code;
    // `validation_failed` on this read is the id in the address: it takes nothing else.
    body =
      code === 'training_not_found' || code === 'validation_failed' ? (
        <div className="flex flex-col items-start gap-3">
          <p>Treino não encontrado.</p>
          <BackLink />
        </div>
      ) : (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p>{TRAINING_ERROR}</p>
          <Button type="button" variant="secondary" onClick={() => void query.refetch()}>
            Tentar novamente
          </Button>
        </div>
      );
  } else if (actor !== null && query.data !== undefined) {
    body = <Screen training={query.data} actor={actor} />;
  }

  return <div className="mx-auto flex max-w-2xl flex-col gap-4">{body}</div>;
}

import { can } from '@escolinha/shared';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { NO_ACCESS } from './labels';
import { TrainingEditor } from './training-editor';

/** `/treinos/novo`: only users with the coach role create trainings (M5-D5). */
export function NewTrainingPage() {
  const { actor, status } = useCurrentActor();
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {status === 'loading' ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : actor !== null && can(actor, 'trainings.create') ? (
        <TrainingEditor training={null} canDuplicate={false} canDelete={false} />
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </div>
  );
}

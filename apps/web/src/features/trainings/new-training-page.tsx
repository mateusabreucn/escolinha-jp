import { can } from '@escolinha/shared';
import { Page } from '@/components/ui/page';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { BACK_TO_TRAININGS, NO_ACCESS } from './labels';
import { TrainingEditor } from './training-editor';

/** `/treinos/novo`: only users with the coach role create trainings (M5-D5). */
export function NewTrainingPage() {
  const { actor, status } = useCurrentActor();
  if (status !== 'loading' && actor !== null && can(actor, 'trainings.create')) {
    return <TrainingEditor training={null} canDuplicate={false} canDelete={false} />;
  }
  return (
    <Page title="Novo treino" back={BACK_TO_TRAININGS}>
      {status === 'loading' ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </Page>
  );
}

import { useParams } from 'react-router';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { useListBackLink } from '@/lib/list-view';
import { canListAthletes } from './access';
import { AthleteProfile } from './athlete-profile';

/** `/atletas/:id`: the profile of one athlete, with a way back to "Atletas" for who has it. */
export function AthleteProfilePage() {
  const { id } = useParams();
  const { actor, user } = useCurrentActor();
  const back = {
    ...useListBackLink('athletes', '/atletas', user?.id ?? null),
    label: 'Voltar aos atletas',
  };

  if (id === undefined) return null;
  return (
    <AthleteProfile
      key={id}
      athleteId={id}
      fallbackTitle="Atleta"
      {...(canListAthletes(actor) && { back })}
    />
  );
}

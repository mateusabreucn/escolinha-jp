import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { useListBackLink } from '@/lib/list-view';
import { canListAthletes } from './access';
import { AthleteProfile } from './athlete-profile';

/** `/atletas/:id`: the profile of one athlete, with a way back to "Atletas" for who has it. */
export function AthleteProfilePage() {
  const { id } = useParams();
  const { actor, user } = useCurrentActor();
  const showBack = canListAthletes(actor);
  const back = useListBackLink('athletes', '/atletas', user?.id ?? null);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {showBack && (
        <Link
          {...back}
          className="flex min-h-11 w-fit items-center gap-1 text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ArrowLeft aria-hidden className="size-4" />
          Atletas
        </Link>
      )}
      {id !== undefined && <AthleteProfile key={id} athleteId={id} />}
    </div>
  );
}

import { can } from '@escolinha/shared';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { AthleteProfile } from './athlete-profile';

/** `/atletas/:id`: the profile of one athlete, with a way back to the list for management. */
export function AthleteProfilePage() {
  const { id } = useParams();
  const { actor } = useCurrentActor();
  const showBack = actor !== null && can(actor, 'athletes.list');

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {showBack && (
        <Link
          to="/atletas"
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

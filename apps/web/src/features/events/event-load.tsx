import { getApiEventsByIdOptions, type EventDetail } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { canSeeEvents } from './access';
import { BackToAgenda } from './family-links';
import { LOAD_ERROR, NOT_FOUND } from './labels';

export function BackToEvents() {
  return (
    <Link
      to="/eventos"
      className="flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      Voltar aos eventos
    </Link>
  );
}

/** Reads the event of the address, with its loading, not found and error states. */
export function LoadEvent({ children }: { children: (event: EventDetail) => ReactNode }) {
  const { id = '' } = useParams();
  const { actor } = useCurrentActor();
  const query = useQuery({ ...getApiEventsByIdOptions({ path: { id } }), retry: false });

  if (query.data) return children(query.data);
  if (query.isPending) return <LoadingNote />;
  // `validation_failed` is an id in the address that is not an id at all.
  const code = readApiError(query.error)?.code;
  if (code === 'event_not_found' || code === 'validation_failed') {
    return (
      <>
        <p>{NOT_FOUND}</p>
        {canSeeEvents(actor) ? <BackToEvents /> : <BackToAgenda />}
      </>
    );
  }
  return <RetryNote message={LOAD_ERROR} onRetry={() => void query.refetch()} />;
}

import { getApiEventsByIdOptions, type EventDetail } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import { readApiError } from '@/features/auth/api-error';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { LOAD_ERROR, NOT_FOUND } from './labels';

export const BACK_TO_EVENTS = { to: '/eventos', label: 'Voltar aos eventos' };

/**
 * Reads the event of the address, with its loading, not found and error states. A screen whose
 * title is the event's own gives a `frame`: the page around those states.
 */
export function LoadEvent({
  children,
  frame = (note) => note,
}: {
  children: (event: EventDetail) => ReactNode;
  frame?: (note: ReactNode) => ReactNode;
}) {
  const { id = '' } = useParams();
  const query = useQuery({ ...getApiEventsByIdOptions({ path: { id } }), retry: false });

  if (query.data) return children(query.data);
  if (query.isPending) return frame(<LoadingNote />);
  // `validation_failed` is an id in the address that is not an id at all.
  const code = readApiError(query.error)?.code;
  if (code === 'event_not_found' || code === 'validation_failed') {
    return frame(<p>{NOT_FOUND}</p>);
  }
  return frame(<RetryNote message={LOAD_ERROR} onRetry={() => void query.refetch()} />);
}

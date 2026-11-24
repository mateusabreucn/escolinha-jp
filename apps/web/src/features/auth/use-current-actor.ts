import { getApiAuthMeOptions, type CurrentUser } from '@escolinha/api-client';
import type { Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { readApiError } from './api-error';

/** Builds the permission actor from `GET /auth/me`, the same shape the API checks with. */
export function toActor(user: CurrentUser): Actor {
  return {
    userId: user.id,
    personId: user.personId,
    roles: user.roles,
    derived: user.derived,
  };
}

export type SessionStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error';

/**
 * The signed-in user, from the session cookie via `GET /auth/me`. `actor` is what `can()` takes;
 * hiding UI with it is a convenience, the API stays the authority.
 */
export function useCurrentActor() {
  const query = useQuery({ ...getApiAuthMeOptions(), retry: false, staleTime: 60_000 });
  const user = query.data ?? null;
  const actor = useMemo(() => (user ? toActor(user) : null), [user]);

  let status: SessionStatus;
  if (user) status = 'authenticated';
  else if (query.isPending) status = 'loading';
  else if (readApiError(query.error)?.code === 'unauthorized') status = 'unauthenticated';
  else status = 'error';

  return { actor, user, status, refetch: query.refetch };
}

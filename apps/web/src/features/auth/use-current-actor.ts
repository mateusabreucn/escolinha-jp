import { getApiAuthMeOptions, type CurrentUser } from '@escolinha/api-client';
import type { Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { readApiError } from './api-error';
import { useOfflineUser } from './offline-user';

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
 *
 * Under the offline roll call route only, when `/auth/me` could not be reached, the user
 * remembered on this phone stands in (`offline: true`); a 401 always wins over it.
 */
export function useCurrentActor() {
  const query = useQuery({ ...getApiAuthMeOptions(), retry: false, staleTime: 60_000 });
  const cached = useOfflineUser();
  const unauthorized = readApiError(query.error)?.code === 'unauthorized';
  const offline = !query.data && !unauthorized && cached !== null;
  const user = query.data ?? (offline ? cached : null);
  const actor = useMemo(() => (user ? toActor(user) : null), [user]);

  let status: SessionStatus;
  if (user) status = 'authenticated';
  else if (query.isPending) status = 'loading';
  else if (unauthorized) status = 'unauthenticated';
  else status = 'error';

  return { actor, user, status, offline, error: query.error, refetch: query.refetch };
}

import type { CurrentUserWithContexts } from '@escolinha/api-client';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { CachedUser } from '@/features/attendance/offline-db';

const OfflineUserContext = createContext<CurrentUserWithContexts | null>(null);

/**
 * The user remembered on this phone, given to the screens below when `GET /auth/me` could not be
 * reached. Only `RequireAuth` with `allowOffline` (the roll call route) provides it (M6-D6). What
 * the cache leaves out (e-mail, acting contexts) is empty: no screen there needs it.
 */
export function OfflineUserProvider({
  user,
  children,
}: {
  user: CachedUser | null;
  children: ReactNode;
}) {
  const value = useMemo<CurrentUserWithContexts | null>(
    () => (user ? { ...user, email: '', actingFor: [], coachedAthleteCount: 0 } : null),
    [user],
  );
  return <OfflineUserContext value={value}>{children}</OfflineUserContext>;
}

export function useOfflineUser(): CurrentUserWithContexts | null {
  return useContext(OfflineUserContext);
}

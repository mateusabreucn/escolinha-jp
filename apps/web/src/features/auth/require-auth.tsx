import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  forgetCachedUserUnless,
  readCachedUser,
  type CachedUser,
} from '@/features/attendance/offline-db';
import { loginPathFor } from '@/lib/safe-redirect';
import { isNetworkFailure } from './api-error';
import { OfflineUserProvider } from './offline-user';
import { useCurrentActor } from './use-current-actor';

function LoadingSession() {
  return (
    <p role="status" className="p-4 text-sm text-muted-foreground">
      Carregando…
    </p>
  );
}

/**
 * The user remembered on this phone, read only when `enabled`: `undefined` while reading, `null`
 * when there is none (or the browser refuses the database).
 */
function useCachedUser(enabled: boolean): CachedUser | null | undefined {
  const [cached, setCached] = useState<CachedUser | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    readCachedUser()
      .then((user) => active && setCached(user ?? null))
      .catch(() => active && setCached(null));
    return () => {
      active = false;
    };
  }, [enabled]);
  return enabled ? cached : undefined;
}

/**
 * Route wrapper for everything behind login. Without a session the visitor goes to `/entrar` and
 * comes back to the requested page afterwards.
 *
 * `allowOffline` (the roll call route only, M6-D6): when `GET /auth/me` gets no answer at all, the
 * user remembered on this phone opens the screen, and the session is asked again as soon as the
 * signal returns. A 401 never falls back: it goes to `/entrar` as everywhere else.
 */
export function RequireAuth({
  children,
  allowOffline = false,
}: {
  children: ReactNode;
  allowOffline?: boolean;
}) {
  const { status, error, refetch, user } = useCurrentActor();
  const location = useLocation();
  const confirmedUserId = status === 'authenticated' ? (user?.id ?? null) : null;

  // The user cached for the offline roll call is the last `/auth/me` answer: once the API confirms
  // someone else, or answers 401, the earlier one must open nothing (M6-D6).
  useEffect(() => {
    if (status !== 'authenticated' && status !== 'unauthenticated') return;
    void forgetCachedUserUnless(confirmedUserId).catch(() => undefined);
  }, [status, confirmedUserId]);
  const networkDown = allowOffline && status === 'error' && isNetworkFailure(error);
  // Once fallen back, stay there while `/auth/me` is asked again (a retry with no data is
  // `loading`): unmounting the screen would ask again on mount, and so on.
  const [fellBack, setFellBack] = useState(false);
  if (networkDown && !fellBack) setFellBack(true);
  const cached = useCachedUser(fellBack);
  const offlineUser = cached && (networkDown || (fellBack && status === 'loading')) ? cached : null;

  useEffect(() => {
    if (!fellBack) return;
    const retry = () => void refetch();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [fellBack, refetch]);

  if (status === 'unauthenticated') return <Navigate to={loginPathFor(location)} replace />;
  if (!offlineUser && (status === 'loading' || (networkDown && cached === undefined))) {
    return <LoadingSession />;
  }
  if (!offlineUser && status === 'error') {
    return (
      <div className="mx-auto flex max-w-sm flex-col items-start gap-4 p-4">
        <p role="alert" className="text-sm text-danger">
          Não foi possível verificar sua sessão. Confira sua conexão e tente novamente.
        </p>
        <Button type="button" onClick={() => void refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  }
  // The provider stays in the tree when the session comes back, so the screen is not remounted.
  return <OfflineUserProvider user={offlineUser}>{children}</OfflineUserProvider>;
}

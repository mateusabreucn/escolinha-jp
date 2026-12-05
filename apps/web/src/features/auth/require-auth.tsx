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

/** While on the cached user, `/auth/me` is asked again this often (M6-D6). */
export const SESSION_RETRY_MS = 30_000;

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
 * `allowOffline` (the roll call route only, M6-D6): when `GET /auth/me` gets no answer (no
 * network, or none within the request timeout), the user remembered on this phone opens the
 * screen. The session is then asked again every 30 s, on return to the foreground and on `online`
 * (weak signal keeps `navigator.onLine` true, so `online` alone may never come), until the API
 * answers: the confirmed user then sends the queue, a 401 goes to `/entrar` as everywhere else.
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
  // Once fallen back, only a confirmed user or a 401 leaves the cached one: a retry answered with
  // a 5xx (server or gateway outage) keeps the roll call on screen. A 5xx on the first check, before
  // any fallback, still shows the session error.
  const stillUnconfirmed = status === 'loading' || status === 'error';
  const offlineUser = cached && (networkDown || (fellBack && stillUnconfirmed)) ? cached : null;

  const retrying = fellBack && stillUnconfirmed;
  useEffect(() => {
    if (!retrying) return;
    // A check still in flight is not cancelled by the next trigger.
    const retry = () => void refetch({ cancelRefetch: false });
    const onVisible = () => {
      if (document.visibilityState === 'visible') retry();
    };
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(retry, SESSION_RETRY_MS);
    return () => {
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [retrying, refetch]);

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

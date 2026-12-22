import { client } from '@escolinha/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  forgetCachedUserUnless,
  readCachedUser,
  type CachedUser,
} from '@/features/attendance/offline-db';
import { StoredRollCalls } from '@/features/attendance/stored-roll-calls';
import { EXPIRED_PASSWORD_PATH, loginPathFor } from '@/lib/safe-redirect';
import { readApiError } from './api-error';
import { OfflineUserProvider } from './offline-user';
import { flagPasswordExpired } from './password-session';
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
      // Read again next time: another tab may have signed the user out meanwhile.
      setCached(undefined);
    };
  }, [enabled]);
  return enabled ? cached : undefined;
}

/**
 * `fetch` gave up with no answer. `isNetworkFailure` also trusts `navigator.onLine`, which may turn
 * false after an error answer arrived; an answer must never offer what the phone holds, nor open
 * the roll call kept on it.
 */
function gotNoAnswer(error: unknown): boolean {
  return error instanceof Error && ['TypeError', 'TimeoutError'].includes(error.name);
}

/**
 * A 401 to any request of a screen below ends the remembered user too: the global handler goes to
 * `/entrar` before `/auth/me` is asked again, and nothing may open offline after a 401 (M6-D6).
 * The password change is left out: its 401 is a wrong current password, and an ended session is
 * confirmed by the `/auth/me` its form asks for next.
 */
function useForgetOnUnauthorized() {
  useEffect(() => {
    const id = client.interceptors.response.use((response, request) => {
      if (response.status !== 401) return response;
      if (new URL(request.url).pathname === '/api/auth/password/change') return response;
      void forgetCachedUserUnless(null).catch(() => undefined);
      return response;
    });
    return () => client.interceptors.response.eject(id);
  }, []);
}

/** A 403 `password_expired` to any request of a screen below opens the change screen (DEV-339). */
function useFlagExpiredPassword() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const id = client.interceptors.response.use(async (response) => {
      if (response.status !== 403) return response;
      // A copy is read: the caller still gets the body.
      const body: unknown = await response
        .clone()
        .json()
        .catch(() => null);
      if (readApiError(body)?.code === 'password_expired') await flagPasswordExpired(queryClient);
      return response;
    });
    return () => client.interceptors.response.eject(id);
  }, [queryClient]);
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
 *
 * The other routes never render without a confirmed session: when `/auth/me` gets no answer, their
 * error screen only links to the roll calls kept on this phone.
 *
 * With an expired password every route goes to `/senha-expirada`, the one with `expiredScreen`,
 * which in turn goes home once the password is current. Nothing below an ordinary route mounts
 * meanwhile, so nothing else is asked for or shown.
 */
export function RequireAuth({
  children,
  allowOffline = false,
  expiredScreen = false,
}: {
  children: ReactNode;
  allowOffline?: boolean;
  expiredScreen?: boolean;
}) {
  const { status, error, refetch, user } = useCurrentActor();
  const location = useLocation();
  const expired = status === 'authenticated' && user?.passwordExpired === true;
  // With an expired password nothing may open offline either, so the cached user goes.
  const confirmedUserId = status === 'authenticated' && !expired ? (user?.id ?? null) : null;

  // The user cached for the offline roll call is the last `/auth/me` answer: once the API confirms
  // someone else, or answers 401, the earlier one must open nothing (M6-D6).
  useEffect(() => {
    if (status !== 'authenticated' && status !== 'unauthenticated') return;
    void forgetCachedUserUnless(confirmedUserId).catch(() => undefined);
  }, [status, confirmedUserId]);
  useForgetOnUnauthorized();
  useFlagExpiredPassword();
  const networkDown = allowOffline && status === 'error' && gotNoAnswer(error);
  // Once fallen back, stay there while `/auth/me` is asked again (a retry with no data is
  // `loading`): unmounting the screen would ask again on mount, and so on.
  const [fellBack, setFellBack] = useState(false);
  if (networkDown && !fellBack) setFellBack(true);
  // The router may keep this component from the roll call route to another one, state included:
  // the fallback counts only where it is allowed.
  const onFallback = allowOffline && fellBack;
  const cached = useCachedUser(onFallback);
  // Once fallen back, only a confirmed user or a 401 leaves the cached one: a retry answered with
  // a 5xx (server or gateway outage) keeps the roll call on screen. A 5xx on the first check, before
  // any fallback, still shows the session error.
  const stillUnconfirmed = status === 'loading' || status === 'error';
  const offlineUser = cached && (networkDown || (onFallback && stillUnconfirmed)) ? cached : null;

  const retrying = onFallback && stillUnconfirmed;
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
        {!allowOffline && gotNoAnswer(error) && <StoredRollCalls />}
      </div>
    );
  }
  if (status === 'authenticated' && expired !== expiredScreen) {
    return <Navigate to={expired ? EXPIRED_PASSWORD_PATH : '/'} replace />;
  }
  // The provider stays in the tree when the session comes back, so the screen is not remounted.
  return <OfflineUserProvider user={offlineUser}>{children}</OfflineUserProvider>;
}

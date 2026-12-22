import { client } from '@escolinha/api-client';
import type { createBrowserRouter } from 'react-router';
import { isPublicPath, loginPathFor } from '@/lib/safe-redirect';

type AppRouter = Pick<ReturnType<typeof createBrowserRouter>, 'state' | 'navigate'>;

/**
 * Auth endpoints answer 401 for their own reasons (wrong password, no session yet, already logged
 * out) and their callers handle it, so those never trigger the global redirect.
 */
const OWN_401_PREFIXES = [
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/me',
  '/api/auth/invite/',
  '/api/auth/password/forgot',
  '/api/auth/password/reset',
  // A wrong current password answers 401: the session is still good.
  '/api/auth/password/change',
];

/**
 * Any other 401 means the session ended: go to `/entrar`, remembering the page. Public pages are left alone, so the handler can't loop on them. Returns an uninstall
 * function.
 */
export function installUnauthorizedHandler({ router }: { router: AppRouter }): () => void {
  const id = client.interceptors.response.use((response, request) => {
    if (response.status !== 401) return response;
    const { pathname } = new URL(request.url);
    if (OWN_401_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return response;

    const { location } = router.state;
    if (isPublicPath(location.pathname)) return response;

    // The cached data is dropped by the public layout the user lands on (see `PublicLayout`).
    void router.navigate(loginPathFor(location), { replace: true });
    return response;
  });
  return () => client.interceptors.response.eject(id);
}

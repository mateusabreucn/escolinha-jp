/** Pages anyone can open. Never a return target, and never redirected away from on a 401. */
const PUBLIC_PATHS = ['/entrar', '/esqueci-a-senha', '/convite', '/redefinir-senha', '/inscricao'];

/** The forced password change: reached through the route guard, never a page to return to. */
export const EXPIRED_PASSWORD_PATH = '/senha-expirada';

/** Case and trailing slashes do not make another page: `/ENTRAR/` is the login page too. */
function normalizePathname(pathname: string): string {
  return pathname.toLowerCase().replace(/\/+$/, '');
}

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.includes(normalizePathname(pathname));
}

function isExpiredPasswordPath(pathname: string): boolean {
  return normalizePathname(pathname) === EXPIRED_PASSWORD_PATH;
}

const PLACEHOLDER_ORIGIN = 'http://internal.invalid';

function hasUnsafeCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    // Backslash and control characters (tab, newline…) are read as "/" by some browsers.
    if (char === '\\' || code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Accepts only a path inside this app (one leading "/", same origin once parsed) as the page to
 * return to after login. Everything else gives `null`, so `?voltar=` can never become an open
 * redirect. Public pages are refused too: returning to `/entrar` would only show the login again.
 */
export function safeInternalPath(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || hasUnsafeCharacter(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, PLACEHOLDER_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== PLACEHOLDER_ORIGIN || isPublicPath(url.pathname)) return null;
  if (isExpiredPasswordPath(url.pathname)) return null;
  // Dot segments can collapse `/..//host` into `//host`, which browsers read as another site.
  if (url.pathname.startsWith('//')) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The login URL that brings the user back to `location` afterwards. */
export function loginPathFor(location: { pathname: string; search: string; hash: string }): string {
  const target = safeInternalPath(`${location.pathname}${location.search}${location.hash}`);
  if (target === null || target === '/') return '/entrar';
  return `/entrar?voltar=${encodeURIComponent(target)}`;
}

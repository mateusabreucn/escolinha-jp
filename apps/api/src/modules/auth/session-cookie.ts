import type { CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyReply } from 'fastify';
import type { AppConfig } from '../../config/env.js';

/**
 * `__Host-` pins the cookie to this exact host over HTTPS. Browsers refuse it without HTTPS, so
 * development and test use the plain name (M3-D3).
 */
export function sessionCookieName(appEnv: AppConfig['appEnv']): string {
  return appEnv === 'staging' || appEnv === 'production' ? '__Host-jp_session' : 'jp_session';
}

const BASE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: '/',
} as const satisfies CookieSerializeOptions;

/** Same-origin only, unreadable from JavaScript, kept until the session's own expiry. */
export function sessionCookieOptions(expires: Date): CookieSerializeOptions {
  return { ...BASE_OPTIONS, expires };
}

export function setSessionCookie(
  reply: FastifyReply,
  appEnv: AppConfig['appEnv'],
  token: string,
  expires: Date,
): void {
  reply.setCookie(sessionCookieName(appEnv), token, sessionCookieOptions(expires));
}

export function clearSessionCookie(reply: FastifyReply, appEnv: AppConfig['appEnv']): void {
  // Same attributes as when set: a `__Host-` cookie is only replaced by one that is Secure with Path=/.
  reply.clearCookie(sessionCookieName(appEnv), BASE_OPTIONS);
}

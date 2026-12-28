import type { Actor } from '@escolinha/shared';
import type { FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { AppConfig } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { errorResponseSchema, forbidden, unauthorized } from '../../http/errors.js';
import type { DbExecutor } from './auth.repository.js';
import { reloadSession, resolveSession } from './auth.service.js';
import { sessionCookieName, setSessionCookie } from './session-cookie.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Who is calling, from a valid session cookie; null for anonymous requests. */
    actor: Actor | null;
    /**
     * The session behind `actor`, so routes can tell the current session apart, and whether the
     * user's password has expired (DEV-339), which `requireSession` acts on.
     */
    authSession: { id: string; passwordExpired: boolean; reloadActor: ReloadActor } | null;
  }
}

/**
 * Reads the caller again with the given transaction: the roles, links and coached athletes they
 * have now. Throws what `requireSession` would answer now (401, or 403 `password_expired`). For a
 * service that waits between its first check and its writes (DEV-359); nothing else needs it.
 */
export type ReloadActor = (tx: DbExecutor) => Promise<Actor>;

export interface AuthPluginOptions {
  db: Db;
  config: Pick<AppConfig, 'appEnv'>;
  /** The app clock: the day the coached athletes are computed for (M5-D1). */
  now?: () => Date;
}

/** Routes under this prefix are public and session-free (`apps/api/src/modules/public`). */
const PUBLIC_PREFIX = '/api/public/';

/**
 * The only routes that need a session and still answer while the user's password has expired
 * (DEV-339): who am I, change the password, see or end the own sessions, log out. Every other
 * route that uses `requireSession`, a new one included, answers 403 `password_expired`. Keyed as
 * `METHOD /full/route/:param`, the form `request.routeOptions.url` has.
 */
export const PASSWORD_EXPIRED_ALLOWED_ROUTES: ReadonlySet<string> = new Set([
  'GET /api/auth/me',
  'POST /api/auth/password/change',
  'POST /api/auth/logout',
  'GET /api/auth/sessions',
  'DELETE /api/auth/sessions/:id',
  'DELETE /api/auth/sessions',
]);

export const passwordExpired = () =>
  forbidden('password_expired', 'Sua senha expirou. Troque a senha para continuar.');

/**
 * Reads the session cookie on every request and sets `request.actor` (or leaves it null). It
 * never rejects a request by itself: routes that need a session add `onRequest: requireSession`.
 */
export const authPlugin = fp<AuthPluginOptions>(
  (app, { db, config, now = () => new Date() }, done) => {
    const cookieName = sessionCookieName(config.appEnv);
    app.decorateRequest('actor', null);
    app.decorateRequest('authSession', null);

    app.addHook('onRequest', async (request, reply) => {
      // The public read API (M9-D11) never reads a session, so it never refreshes one: a
      // `Set-Cookie` on an answer that shared caches keep would hand one person's session to others.
      if (request.routeOptions.url?.startsWith(PUBLIC_PREFIX)) return;
      const token = request.cookies[cookieName];
      if (!token) return;
      // Session expiry runs on the real clock; only the coached athletes follow the app clock.
      const resolved = await resolveSession(db, token, new Date(), now());
      if (!resolved) return;
      request.actor = resolved.actor;
      request.authSession = {
        id: resolved.sessionId,
        passwordExpired: resolved.passwordExpired,
        async reloadActor(tx) {
          const current = await reloadSession(tx, resolved.sessionId, new Date(), now());
          if (!current) throw unauthorized();
          if (current.passwordExpired) throw passwordExpired();
          return current.actor;
        },
      };
      if (resolved.refreshedExpiresAt) {
        setSessionCookie(reply, config.appEnv, token, resolved.refreshedExpiresAt);
      }
    });

    // Every route behind `requireSession` can answer 403 `password_expired` (and `forbidden`), so
    // the contract declares it there even when the route's own schema does not.
    app.addHook('onRoute', (route) => {
      const hooks = [route.onRequest ?? []].flat();
      if (!hooks.includes(requireSession) || !route.schema) return;
      const response = (route.schema.response ?? {}) as Record<string, unknown>;
      if ('403' in response) return;
      route.schema = { ...route.schema, response: { ...response, 403: errorResponseSchema } };
    });
    done();
  },
  { name: 'auth', dependencies: ['@fastify/cookie'] },
);

/**
 * Route hook: answers 401 unless the request carries a valid session, and 403 `password_expired`
 * while the user's password has expired, except on `PASSWORD_EXPIRED_ALLOWED_ROUTES` (DEV-339).
 * Use as `onRequest`. The block is neither logged nor audited: it is the same on every request
 * until the password is changed.
 */
export function requireSession(request: FastifyRequest): Promise<void> {
  if (!request.actor || !request.authSession) return Promise.reject(unauthorized());
  if (
    request.authSession.passwordExpired &&
    !PASSWORD_EXPIRED_ALLOWED_ROUTES.has(`${request.method} ${request.routeOptions.url ?? ''}`)
  ) {
    return Promise.reject(passwordExpired());
  }
  return Promise.resolve();
}

/** The actor and session of a request that passed `requireSession`. */
export function sessionOf(request: FastifyRequest): {
  actor: Actor;
  sessionId: string;
  reloadActor: ReloadActor;
} {
  if (!request.actor || !request.authSession) throw unauthorized();
  const { id, reloadActor } = request.authSession;
  return { actor: request.actor, sessionId: id, reloadActor };
}

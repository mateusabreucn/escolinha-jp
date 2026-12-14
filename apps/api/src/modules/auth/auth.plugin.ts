import type { Actor } from '@escolinha/shared';
import type { FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { AppConfig } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { unauthorized } from '../../http/errors.js';
import { resolveSession } from './auth.service.js';
import { sessionCookieName, setSessionCookie } from './session-cookie.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Who is calling, from a valid session cookie; null for anonymous requests. */
    actor: Actor | null;
    /** The session behind `actor`, so routes can tell the current session apart. */
    authSession: { id: string } | null;
  }
}

export interface AuthPluginOptions {
  db: Db;
  config: Pick<AppConfig, 'appEnv'>;
  /** The app clock: the day the coached athletes are computed for (M5-D1). */
  now?: () => Date;
}

/** Routes under this prefix are public and session-free (`apps/api/src/modules/public`). */
const PUBLIC_PREFIX = '/api/public/';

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
      request.authSession = { id: resolved.sessionId };
      if (resolved.refreshedExpiresAt) {
        setSessionCookie(reply, config.appEnv, token, resolved.refreshedExpiresAt);
      }
    });
    done();
  },
  { name: 'auth', dependencies: ['@fastify/cookie'] },
);

/** Route hook: answers 401 unless the request carries a valid session. Use as `onRequest`. */
export function requireSession(request: FastifyRequest): Promise<void> {
  if (!request.actor || !request.authSession) return Promise.reject(unauthorized());
  return Promise.resolve();
}

/** The actor and session of a request that passed `requireSession`. */
export function sessionOf(request: FastifyRequest): { actor: Actor; sessionId: string } {
  if (!request.actor || !request.authSession) throw unauthorized();
  return { actor: request.actor, sessionId: request.authSession.id };
}

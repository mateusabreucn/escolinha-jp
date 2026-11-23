import rateLimit from '@fastify/rate-limit';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppConfig } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { errorResponseSchema, rateLimited } from '../../http/errors.js';
import { requireSession, sessionOf } from './auth.plugin.js';
import {
  currentUserSchema,
  loginBodySchema,
  noContentSchema,
  ownSessionListSchema,
  sessionIdParamsSchema,
} from './auth.schemas.js';
import {
  getCurrentUser,
  listOwnSessions,
  login,
  logout,
  revokeOtherOwnSessions,
  revokeOwnSession,
} from './auth.service.js';
import { LoginFailureCounter } from './login-failures.js';
import { clearSessionCookie, setSessionCookie } from './session-cookie.js';

export interface AuthRoutesOptions {
  db: Db;
  config: Pick<AppConfig, 'appEnv'>;
}

// M3-D9: login 10/min per IP; 5 failures per 15 min per (email, IP) pair.
const LOGIN_PER_IP = { max: 10, timeWindow: 60_000 };
const PAIR_FAILURES = { maxFailures: 5, windowMs: 15 * 60_000 };

export const authRoutes: FastifyPluginAsyncZod<AuthRoutesOptions> = async (app, { db, config }) => {
  // In memory: the API runs as one instance. Keyed on request.ip, which DEV-83 makes the real
  // client address behind Caddy. Rejections reach the shared error handler as a 429.
  await app.register(rateLimit, { global: false, errorResponseBuilder: () => rateLimited() });
  const failures = new LoginFailureCounter(PAIR_FAILURES);

  // Session data must never be stored by a browser or proxy cache.
  app.addHook('onSend', (_request, reply, payload, done) => {
    reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.post(
    '/auth/login',
    {
      config: { rateLimit: LOGIN_PER_IP },
      schema: {
        tags: ['auth'],
        summary: 'Log in with email and password',
        body: loginBodySchema,
        response: {
          200: currentUserSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { session, user } = await login(db, failures, {
        email: request.body.email,
        password: request.body.password,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
        previousSessionId: request.authSession?.id ?? null,
      });
      setSessionCookie(reply, config.appEnv, session.token, session.expiresAt);
      return reply.code(200).send(user);
    },
  );

  app.post(
    '/auth/logout',
    {
      onRequest: requireSession,
      schema: {
        tags: ['auth'],
        summary: 'Log out of the current session',
        response: { 204: noContentSchema, 401: errorResponseSchema, 403: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await logout(db, sessionOf(request).sessionId);
      clearSessionCookie(reply, config.appEnv);
      return reply.code(204).send();
    },
  );

  app.get(
    '/auth/me',
    {
      onRequest: requireSession,
      schema: {
        tags: ['auth'],
        summary: 'Current user',
        response: { 200: currentUserSchema, 401: errorResponseSchema },
      },
    },
    async (request, reply) => {
      return reply.code(200).send(await getCurrentUser(db, sessionOf(request).actor));
    },
  );

  app.get(
    '/auth/sessions',
    {
      onRequest: requireSession,
      schema: {
        tags: ['auth'],
        summary: 'List own active sessions',
        response: { 200: ownSessionListSchema, 401: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor, sessionId } = sessionOf(request);
      return reply.code(200).send({ sessions: await listOwnSessions(db, actor, sessionId) });
    },
  );

  app.delete(
    '/auth/sessions/:id',
    {
      onRequest: requireSession,
      schema: {
        tags: ['auth'],
        summary: 'Revoke one own session',
        params: sessionIdParamsSchema,
        response: {
          204: noContentSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor, sessionId } = sessionOf(request);
      await revokeOwnSession(db, actor, request.params.id);
      if (request.params.id === sessionId) clearSessionCookie(reply, config.appEnv);
      return reply.code(204).send();
    },
  );

  app.delete(
    '/auth/sessions',
    {
      onRequest: requireSession,
      schema: {
        tags: ['auth'],
        summary: 'Revoke all own sessions except the current one',
        response: { 204: noContentSchema, 401: errorResponseSchema, 403: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor, sessionId } = sessionOf(request);
      await revokeOtherOwnSessions(db, actor, sessionId);
      return reply.code(204).send();
    },
  );
};

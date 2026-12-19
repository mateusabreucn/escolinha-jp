import rateLimit from '@fastify/rate-limit';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppConfig } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { errorResponseSchema, rateLimited } from '../../http/errors.js';
import { requireSession, sessionOf } from './auth.plugin.js';
import {
  acceptInviteBodySchema,
  changePasswordBodySchema,
  changePasswordResponseSchema,
  currentUserSchema,
  currentUserWithContextsSchema,
  forgotPasswordBodySchema,
  loginBodySchema,
  noContentSchema,
  ownSessionListSchema,
  resetPasswordBodySchema,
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
import {
  acceptInvite,
  changePassword,
  requestPasswordReset,
  resetPassword,
} from './credentials.service.js';
import { LoginFailureCounter } from './login-failures.js';
import { clearSessionCookie, setSessionCookie } from './session-cookie.js';

export interface AuthRoutesOptions {
  db: Db;
  config: Pick<AppConfig, 'appEnv'>;
  /**
   * The app clock: the date a password changed while logged in is set at (DEV-338), and the
   * moment the password expiry is checked against (DEV-339).
   */
  now?: () => Date;
}

// M3-D9: login 10/min per IP; 5 failures per 15 min per (email, IP) pair.
const LOGIN_PER_IP = { max: 10, timeWindow: 60_000 };
const PAIR_FAILURES = { maxFailures: 5, windowMs: 15 * 60_000 };
// M3-D9: forgot password 5/hour per IP; invite acceptance and reset 10/hour per IP, each its own count.
const HOUR_MS = 60 * 60_000;
const FORGOT_PER_IP = { max: 5, timeWindow: HOUR_MS };
const INVITE_ACCEPT_PER_IP = { max: 10, timeWindow: HOUR_MS };
const RESET_PER_IP = { max: 10, timeWindow: HOUR_MS };
// DEV-338: changing the password while logged in, 10/hour per (user, IP) pair, successes included,
// so a stolen session can't guess the current password at speed. Counted before the session is
// required: an anonymous request is counted on its IP alone and then answers 401.
const CHANGE_PER_USER_AND_IP = {
  max: 10,
  timeWindow: HOUR_MS,
  keyGenerator: (request: FastifyRequest) => `${request.actor?.userId ?? '-'}|${request.ip}`,
};

export const authRoutes: FastifyPluginAsyncZod<AuthRoutesOptions> = async (
  app,
  { db, config, now = () => new Date() },
) => {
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
      const { session, user } = await login(
        db,
        failures,
        {
          email: request.body.email,
          password: request.body.password,
          ip: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
          previousSessionId: request.authSession?.id ?? null,
        },
        new Date(),
        now(),
      );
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
        summary: 'Current user, derived roles and whose area they may open',
        response: { 200: currentUserWithContextsSchema, 401: errorResponseSchema },
      },
    },
    async (request, reply) => {
      return reply.code(200).send(await getCurrentUser(db, sessionOf(request).actor, now()));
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

  // Invite and reset tokens arrive in the JSON body, never in the URL (M3-D7), so they stay out of
  // access logs; nothing here logs the body.
  app.post(
    '/auth/invite/accept',
    {
      config: { rateLimit: INVITE_ACCEPT_PER_IP },
      schema: {
        tags: ['auth'],
        summary: 'Accept an invite: set a password and log in',
        body: acceptInviteBodySchema,
        response: {
          200: currentUserSchema,
          400: errorResponseSchema,
          403: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { session, user } = await acceptInvite(db, {
        token: request.body.token,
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
    '/auth/password/forgot',
    {
      config: { rateLimit: FORGOT_PER_IP },
      schema: {
        tags: ['auth'],
        summary: 'Request a password reset email',
        body: forgotPasswordBodySchema,
        response: {
          204: noContentSchema,
          400: errorResponseSchema,
          403: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      // Always 204, so the answer never says whether the email has an account (M3-D8).
      await requestPasswordReset(db, request.body.email);
      return reply.code(204).send();
    },
  );

  app.post(
    '/auth/password/reset',
    {
      config: { rateLimit: RESET_PER_IP },
      schema: {
        tags: ['auth'],
        summary: 'Set a new password with a reset token',
        body: resetPasswordBodySchema,
        response: {
          204: noContentSchema,
          400: errorResponseSchema,
          403: errorResponseSchema,
          422: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const userId = await resetPassword(db, {
        token: request.body.token,
        password: request.body.password,
      });
      // Every session of the user is gone: drop this browser's cookie if it was one of them.
      if (request.actor?.userId === userId) clearSessionCookie(reply, config.appEnv);
      return reply.code(204).send();
    },
  );

  app.post(
    '/auth/password/change',
    {
      onRequest: requireSession,
      config: { rateLimit: CHANGE_PER_USER_AND_IP },
      schema: {
        tags: ['auth'],
        summary: 'Change own password while logged in',
        body: changePasswordBodySchema,
        response: {
          200: changePasswordResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          422: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor, sessionId } = sessionOf(request);
      const { passwordExpiresAt } = await changePassword(
        db,
        actor,
        sessionId,
        {
          currentPassword: request.body.currentPassword,
          newPassword: request.body.newPassword,
          ip: request.ip,
        },
        now(),
      );
      return reply.code(200).send({ passwordExpiresAt: passwordExpiresAt.toISOString() });
    },
  );
};

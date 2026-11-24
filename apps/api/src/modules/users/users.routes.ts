import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { noContentSchema } from '../auth/auth.schemas.js';
import {
  inviteUserBodySchema,
  setRolesBodySchema,
  updateUserBodySchema,
  userIdParamsSchema,
  userListQuerySchema,
  userListSchema,
  userSummarySchema,
} from './users.schemas.js';
import {
  deactivateUser,
  inviteUser,
  listUsers,
  reactivateUser,
  resendInvite,
  setUserRoles,
  updateUser,
} from './users.service.js';

export interface UsersRoutesOptions {
  db: Db;
}

/** Every refusal a route with a target user can answer; each route adds its own 2xx. */
const targetErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
};

/**
 * Users and roles administration, admin only (M3-D13). Every route needs a session; the service
 * checks `can()` and the M3-D13 guards. Non-GET requests also pass the Origin check (M3-D4).
 */
export const usersRoutes: FastifyPluginAsyncZod<UsersRoutesOptions> = (app, { db }) => {
  // Names and emails: never stored by a browser or proxy cache.
  app.addHook('onSend', (_request, reply, payload, done) => {
    reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/users',
    {
      onRequest: requireSession,
      schema: {
        tags: ['users'],
        summary: 'List users, with search and filters',
        querystring: userListQuerySchema,
        response: {
          200: userListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listUsers(db, actor, request.query));
    },
  );

  app.post(
    '/users',
    {
      onRequest: requireSession,
      schema: {
        tags: ['users'],
        summary: 'Invite a user by email',
        body: inviteUserBodySchema,
        response: {
          201: userSummarySchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const user = await inviteUser(db, actor, request.body, { ip: request.ip });
      return reply.code(201).send(user);
    },
  );

  app.patch(
    '/users/:id',
    {
      onRequest: requireSession,
      schema: {
        tags: ['users'],
        summary: 'Edit full name, or login email while invited',
        params: userIdParamsSchema,
        body: updateUserBodySchema,
        response: { 200: userSummarySchema, ...targetErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const user = await updateUser(db, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(user);
    },
  );

  app.put(
    '/users/:id/roles',
    {
      onRequest: requireSession,
      schema: {
        tags: ['users'],
        summary: 'Replace stored roles',
        params: userIdParamsSchema,
        body: setRolesBodySchema,
        response: { 200: userSummarySchema, ...targetErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const user = await setUserRoles(db, actor, request.params.id, request.body.roles, {
        ip: request.ip,
      });
      return reply.code(200).send(user);
    },
  );

  app.post(
    '/users/:id/deactivate',
    {
      onRequest: requireSession,
      schema: {
        tags: ['users'],
        summary: 'Deactivate a user and end their sessions',
        params: userIdParamsSchema,
        response: { 200: userSummarySchema, ...targetErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const user = await deactivateUser(db, actor, request.params.id, { ip: request.ip });
      return reply.code(200).send(user);
    },
  );

  app.post(
    '/users/:id/reactivate',
    {
      onRequest: requireSession,
      schema: {
        tags: ['users'],
        summary: 'Reactivate a user',
        params: userIdParamsSchema,
        response: { 200: userSummarySchema, ...targetErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const user = await reactivateUser(db, actor, request.params.id, { ip: request.ip });
      return reply.code(200).send(user);
    },
  );

  app.post(
    '/users/:id/invite',
    {
      onRequest: requireSession,
      schema: {
        tags: ['users'],
        summary: 'Resend the invite to an invited user',
        params: userIdParamsSchema,
        response: { 204: noContentSchema, ...targetErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await resendInvite(db, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  return Promise.resolve();
};

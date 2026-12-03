import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import {
  addMembersBodySchema,
  addMembersResultSchema,
  coachListSchema,
  createGroupBodySchema,
  groupIdParamsSchema,
  groupListQuerySchema,
  groupListSchema,
  groupMemberParamsSchema,
  groupSchema,
  leaveBodySchema,
  leaveResultSchema,
  memberListSchema,
  membersQuerySchema,
  putGroupCoachesBodySchema,
  suggestionListSchema,
  updateGroupBodySchema,
} from './groups.schemas.js';
import {
  addMembers,
  assumeGroup,
  createGroup,
  getGroup,
  leaveGroup,
  listCoaches,
  listGroups,
  listMembers,
  putGroupCoaches,
  setGroupActive,
  suggestMembers,
  updateGroup,
  type GroupsDeps,
} from './groups.service.js';

export interface GroupsRoutesOptions {
  db: Db;
  /** The clock for today's date and the category's reference year; tests pass a fixed one. */
  now: () => Date;
}

const tags = ['groups'];

/** Every refusal a route on one group can answer; each route adds its own 2xx. */
const groupErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
};

/**
 * Coaches, groups, their coaches and rosters with history, and member suggestions (M5 spec §5,
 * M5-D3, D4, D16 to D18). Every route needs a session; the service checks `can()` on the loaded
 * group with its coaches. A group the caller may not see answers 404, one they may see but not
 * change answers 403. Non-GET requests also pass the Origin check (M3-D4).
 */
export const groupsRoutes: FastifyPluginAsyncZod<GroupsRoutesOptions> = (app, { db, now }) => {
  const deps: GroupsDeps = { db, now };

  app.get(
    '/coaches',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List active coaches, to pick the coaches of a group',
        response: { 200: coachListSchema, 401: errorResponseSchema, 403: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listCoaches(deps, actor));
    },
  );

  app.get(
    '/groups',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List groups, with coach names and member count',
        querystring: groupListQuerySchema,
        response: {
          200: groupListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listGroups(deps, actor, request.query));
    },
  );

  app.post(
    '/groups',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Create a group; a coach who creates one becomes its lead',
        body: createGroupBodySchema,
        response: {
          201: groupSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const group = await createGroup(deps, actor, request.body, { ip: request.ip });
      return reply.code(201).send(group);
    },
  );

  app.get(
    '/groups/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Read a group with its hints and coaches',
        params: groupIdParamsSchema,
        response: {
          200: groupSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getGroup(deps, actor, request.params.id));
    },
  );

  app.patch(
    '/groups/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Update a group',
        params: groupIdParamsSchema,
        body: updateGroupBodySchema,
        response: { 200: groupSchema, ...groupErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const group = await updateGroup(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(group);
    },
  );

  app.post(
    '/groups/:id/deactivate',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Deactivate a group; its memberships stay open',
        params: groupIdParamsSchema,
        response: { 200: groupSchema, ...groupErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const group = await setGroupActive(deps, actor, request.params.id, false, {
        ip: request.ip,
      });
      return reply.code(200).send(group);
    },
  );

  app.post(
    '/groups/:id/reactivate',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Reactivate a group',
        params: groupIdParamsSchema,
        response: { 200: groupSchema, ...groupErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const group = await setGroupActive(deps, actor, request.params.id, true, {
        ip: request.ip,
      });
      return reply.code(200).send(group);
    },
  );

  app.put(
    '/groups/:id/coaches',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Replace the coaches of a group',
        params: groupIdParamsSchema,
        body: putGroupCoachesBodySchema,
        response: { 200: groupSchema, ...groupErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const group = await putGroupCoaches(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(group);
    },
  );

  app.post(
    '/groups/:id/assume',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Add the calling coach to a group (assume the group)',
        params: groupIdParamsSchema,
        response: { 200: groupSchema, ...groupErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const group = await assumeGroup(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(200).send(group);
    },
  );

  app.get(
    '/groups/:id/members',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List the roster on a date, or its whole history',
        params: groupIdParamsSchema,
        querystring: membersQuerySchema,
        response: {
          200: memberListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listMembers(deps, actor, request.params.id, request.query));
    },
  );

  app.post(
    '/groups/:id/members',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Add athletes to a group, with one result per athlete',
        params: groupIdParamsSchema,
        body: addMembersBodySchema,
        response: { 200: addMembersResultSchema, ...groupErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await addMembers(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(result);
    },
  );

  app.post(
    '/groups/:id/members/:athleteId/leave',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Close an athlete membership in a group',
        params: groupMemberParamsSchema,
        body: leaveBodySchema,
        response: { 200: leaveResultSchema, ...groupErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { id, athleteId } = request.params;
      const result = await leaveGroup(deps, actor, id, athleteId, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(result);
    },
  );

  app.get(
    '/groups/:id/suggestions',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Suggest athletes that fit the hints of a group',
        params: groupIdParamsSchema,
        response: {
          200: suggestionListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await suggestMembers(deps, actor, request.params.id));
    },
  );

  return Promise.resolve();
};

import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import {
  assignmentDetailSchema,
  assignmentIdParamsSchema,
  markSeenQuerySchema,
  assignmentListSchema,
  assignmentSchema,
  assignmentWeekSchema,
  athleteIdParamsSchema,
  athleteWeekQuerySchema,
  athleteWeekSchema,
  createAssignmentBodySchema,
  customizeBodySchema,
  customizeResultSchema,
  excludeBodySchema,
  exclusionParamsSchema,
  updateAssignmentBodySchema,
  weekQuerySchema,
} from './assignments.schemas.js';
import {
  assignmentWeek,
  athleteWeek,
  createAssignment,
  customizeForAthlete,
  deleteAssignment,
  excludeAthlete,
  getAssignment,
  listTrainingAssignments,
  markAssignmentSeen,
  restoreAthlete,
  updateAssignment,
  type AssignmentsDeps,
} from './assignments.service.js';
import { assignmentNewsSchema, athleteNewsSchema } from './news.schemas.js';
import { assignmentNews, athleteNews } from './news.service.js';
import { trainingIdParamsSchema } from './trainings.schemas.js';

export interface AssignmentsRoutesOptions {
  db: Db;
  now: () => Date;
}

const tags = ['assignments'];
const noContent = z.undefined().describe('No content');

/** Every refusal a route on one assignment can answer; each route adds its own 2xx and 409. */
const assignmentErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

/**
 * Assignments and weeks (M5 spec §5, M5-D8, D9, D10, D20, D22): who and when a training is
 * for. Every route needs a session; the service checks `can()` on the loaded assignment and its
 * target. An assignment the caller does not manage answers 404; a manager refused an action
 * (customize without the coach role) answers 403. Non-GET requests also pass the Origin check.
 */
export const assignmentsRoutes: FastifyPluginAsyncZod<AssignmentsRoutesOptions> = (
  app,
  { db, now },
) => {
  const deps: AssignmentsDeps = { db, now };

  app.get(
    '/trainings/:id/assignments',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List the assignments of a training that the caller manages',
        params: trainingIdParamsSchema,
        response: {
          200: assignmentListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listTrainingAssignments(deps, actor, request.params.id));
    },
  );

  app.post(
    '/trainings/:id/assignments',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Assign a training to a group or to one athlete on a date',
        params: trainingIdParamsSchema,
        body: createAssignmentBodySchema,
        // 400 code invalid_location. 404: training_not_found, group_not_found,
        // athlete_not_found. 409: group_inactive, athlete_inactive (M5-D8).
        response: { 201: assignmentSchema, ...assignmentErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const assignment = await createAssignment(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(201).send(assignment);
    },
  );

  app.get(
    '/assignments/week',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'The assignments the caller manages in an ISO week (all of them for management)',
        querystring: weekQuerySchema,
        response: {
          200: assignmentWeekSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await assignmentWeek(deps, actor, request.query));
    },
  );

  app.get(
    '/assignments/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Read an assignment with the athletes it reaches and who answered',
        params: assignmentIdParamsSchema,
        response: {
          200: assignmentDetailSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getAssignment(deps, actor, request.params.id));
    },
  );

  app.patch(
    '/assignments/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Change the date, times or location of an assignment nobody answered',
        params: assignmentIdParamsSchema,
        body: updateAssignmentBodySchema,
        // 400 codes: invalid_location, invalid_time_range. 409: assignment_has_feedback.
        response: { 200: assignmentSchema, ...assignmentErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const assignment = await updateAssignment(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(assignment);
    },
  );

  app.delete(
    '/assignments/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Delete an assignment nobody answered',
        params: assignmentIdParamsSchema,
        // 409 code assignment_has_feedback (M5-D8, D19).
        response: { 204: noContent, ...assignmentErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await deleteAssignment(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  app.post(
    '/assignments/:id/exclusions',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Exclude one reached athlete from a group assignment',
        params: assignmentIdParamsSchema,
        body: excludeBodySchema,
        // 409 codes: not_a_group_assignment, athlete_not_reached, assignment_has_feedback.
        response: { 204: noContent, ...assignmentErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await excludeAthlete(deps, actor, request.params.id, request.body, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  app.delete(
    '/assignments/:id/exclusions/:athleteId',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Restore an excluded athlete to a group assignment',
        params: exclusionParamsSchema,
        // 404 codes: assignment_not_found, exclusion_not_found. 409: customized_training_exists
        // (the personalized copy is still scheduled for the athlete that day, DEV-181).
        response: { 204: noContent, ...assignmentErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await restoreAthlete(deps, actor, request.params.id, request.params.athleteId, {
        ip: request.ip,
      });
      return reply.code(204).send();
    },
  );

  app.post(
    '/assignments/:id/customize',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary:
          'Customize a group assignment for one athlete: copy the training, assign it, exclude them',
        params: assignmentIdParamsSchema,
        body: customizeBodySchema,
        // 403 code coach_role_required. 409 codes: not_a_group_assignment, athlete_not_reached,
        // assignment_has_feedback, athlete_inactive (M5-D10).
        response: { 201: customizeResultSchema, ...assignmentErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await customizeForAthlete(
        deps,
        actor,
        request.params.id,
        request.body.athleteId,
        { ip: request.ip },
      );
      return reply.code(201).send(result);
    },
  );

  app.post(
    '/assignments/:id/seen',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Mark an assignment as seen by the caller, for one athlete it reaches',
        params: assignmentIdParamsSchema,
        querystring: markSeenQuerySchema,
        response: {
          204: noContent,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await markAssignmentSeen(deps, actor, request.params.id, request.query.athleteId);
      return reply.code(204).send();
    },
  );

  app.get(
    '/athletes/:id/week',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "One athlete's trainings in an ISO week, with the content and their answers",
        params: athleteIdParamsSchema,
        querystring: athleteWeekQuerySchema,
        response: {
          200: athleteWeekSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply
        .code(200)
        .send(await athleteWeek(deps, actor, request.params.id, request.query.week));
    },
  );

  app.get(
    '/athletes/:id/news',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "What is new in one athlete's trainings: the last 14 days and the next 7",
        params: athleteIdParamsSchema,
        response: {
          200: athleteNewsSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await athleteNews(deps, actor, request.params.id));
    },
  );

  app.get(
    '/assignments/news',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Unread comments under the assignments the caller manages: last 14 days, next 7',
        response: {
          200: assignmentNewsSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await assignmentNews(deps, actor));
    },
  );

  return Promise.resolve();
};

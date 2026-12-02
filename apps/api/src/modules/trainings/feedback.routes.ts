import { commentBodySchema, feedbackBodySchema } from '@escolinha/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { assignmentIdParamsSchema, feedbackSchema } from './assignments.schemas.js';
import {
  assignmentFeedbackListSchema,
  commentIdParamsSchema,
  feedbackCommentListSchema,
  feedbackCommentSchema,
  feedbackParamsSchema,
} from './feedback.schemas.js';
import {
  deleteComment,
  listAssignmentFeedback,
  listComments,
  postComment,
  submitFeedback,
  type FeedbackDeps,
} from './feedback.service.js';

export interface FeedbackRoutesOptions {
  db: Db;
  now: () => Date;
}

const tags = ['feedback'];

const refusals = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

/**
 * Feedback and its comment threads (M5 spec §5, M5-D7, D12, D13, D14, D22, D23). Every route
 * needs a session; the service checks `can()` on the loaded assignment, athlete and answer.
 * Someone outside the assignment or the thread gets 404. Non-GET requests pass the Origin check.
 */
export const feedbackRoutes: FastifyPluginAsyncZod<FeedbackRoutesOptions> = (app, { db, now }) => {
  const deps: FeedbackDeps = { db, now };

  app.put(
    '/assignments/:id/feedback/:athleteId',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Create or replace an athlete's answer to an assignment, with their results",
        params: feedbackParamsSchema,
        body: feedbackBodySchema,
        // 400 codes: invalid_mark, invalid_result. 403: feedback_family_only (the assignment's
        // managers). 409: feedback_not_open, feedback_locked (M5-D13, D23).
        response: { 200: feedbackSchema, ...refusals, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { id, athleteId } = request.params;
      return reply.code(200).send(await submitFeedback(deps, actor, id, athleteId, request.body));
    },
  );

  app.get(
    '/assignments/:id/feedback',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Every answer to an assignment, with results, for its managers',
        params: assignmentIdParamsSchema,
        response: {
          200: assignmentFeedbackListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listAssignmentFeedback(deps, actor, request.params.id));
    },
  );

  app.get(
    '/assignments/:id/feedback/:athleteId/comments',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Read the comment thread under an athlete's answer and mark it read",
        params: feedbackParamsSchema,
        response: {
          200: feedbackCommentListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { id, athleteId } = request.params;
      return reply.code(200).send(await listComments(deps, actor, id, athleteId));
    },
  );

  app.post(
    '/assignments/:id/feedback/:athleteId/comments',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Post a comment under an athlete's answer",
        params: feedbackParamsSchema,
        body: commentBodySchema,
        response: { 201: feedbackCommentSchema, ...refusals },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { id, athleteId } = request.params;
      return reply.code(201).send(await postComment(deps, actor, id, athleteId, request.body));
    },
  );

  app.delete(
    '/feedback-comments/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Delete a comment (soft delete): the author or management',
        params: commentIdParamsSchema,
        response: { 204: z.undefined().describe('No content'), ...refusals },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await deleteComment(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  return Promise.resolve();
};

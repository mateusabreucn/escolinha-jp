import { commentBodySchema, feedbackBodySchema } from '@escolinha/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { assignmentIdParamsSchema, feedbackSchema } from './assignments.schemas.js';
import {
  assignmentFeedbackListSchema,
  feedbackCommentParamsSchema,
  feedbackCommentSchema,
  feedbackCommentThreadSchema,
  feedbackParamsSchema,
} from './feedback.schemas.js';
import {
  deleteComment,
  editComment,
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
 * Feedback and its comment threads (M5 spec §5, M5-D7, D12, D13, D14, D22, DEV-172). Authors edit
 * and delete their comments, admin and management delete any; edits and deletes are audited with
 * the previous text. Every route needs a session; the service checks `can()` on the loaded assignment, athlete and answer.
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
        // managers). 409: feedback_not_open (M5-D13). Nothing locks the answer for now.
        response: { 200: feedbackSchema, ...refusals, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { id, athleteId } = request.params;
      return reply
        .code(200)
        .send(await submitFeedback(deps, actor, id, athleteId, request.body, { ip: request.ip }));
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
          200: feedbackCommentThreadSchema,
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
        // 403 comment_read_only: a guardian while the athlete has an active login (DEV-172).
        response: { 201: feedbackCommentSchema, ...refusals },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { id, athleteId } = request.params;
      return reply.code(201).send(await postComment(deps, actor, id, athleteId, request.body));
    },
  );

  app.patch(
    '/assignments/:id/feedback/:athleteId/comments/:commentId',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Edit your own comment under an answer',
        params: feedbackCommentParamsSchema,
        body: commentBodySchema,
        // 403: comment_not_author, comment_read_only. 409: comment_locked, comment_deleted.
        response: { 200: feedbackCommentSchema, ...refusals, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { id, athleteId, commentId } = request.params;
      return reply.code(200).send(
        await editComment(deps, actor, id, athleteId, commentId, request.body, {
          ip: request.ip,
        }),
      );
    },
  );

  app.delete(
    '/assignments/:id/feedback/:athleteId/comments/:commentId',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Delete a comment under an answer (yours, or any for admin and management)',
        params: feedbackCommentParamsSchema,
        // 403: comment_not_author, comment_read_only. 409: comment_locked, comment_deleted.
        response: {
          204: z.undefined().describe('No content'),
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { id, athleteId, commentId } = request.params;
      await deleteComment(deps, actor, id, athleteId, commentId, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  return Promise.resolve();
};

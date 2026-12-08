import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { removeTrainingMarkReview, reviewTrainingMark } from './mark-reviews.service.js';
import {
  athleteIdParamsSchema,
  athleteMarksSchema,
  athleteRecordsSchema,
  createPersonalMarkBodySchema,
  highlightsBodySchema,
  highlightsSchema,
  marksQuerySchema,
  personalMarkIdParamsSchema,
  personalMarkSchema,
  putReviewBodySchema,
  recordsQuerySchema,
  reviewParamsSchema,
  trainingMarkReviewSchema,
  updatePersonalMarkBodySchema,
} from './marks.schemas.js';
import {
  createPersonalMark,
  editPersonalMark,
  removePersonalMark,
  type MarksDeps,
} from './personal-marks.service.js';
import { athleteMarks, athleteRecords, setRecordHighlights } from './records.service.js';

export interface MarksRoutesOptions {
  db: Db;
  now: () => Date;
}

const tags = ['marks'];

/** 404 also stands for what the caller may not see. */
const writeErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
};

/**
 * Records, mark history and highlights, personal marks and staff reviews of training marks (M7
 * spec §5 Marks, M7-D19, D22, D23 to D29). Every route needs a session; non-GET requests also
 * pass the Origin check. Marks are read one athlete at a time, never across athletes (M7-D27).
 */
export const marksRoutes: FastifyPluginAsyncZod<MarksRoutesOptions> = (app, { db, now }) => {
  const deps: MarksDeps = { db, now };

  // Minors' marks: never kept by a browser or proxy cache.
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/athletes/:id/records',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Records, fastest speed and highlighted disciplines of one athlete',
        params: athleteIdParamsSchema,
        querystring: recordsQuerySchema,
        // 404: athlete_not_found.
        response: {
          200: athleteRecordsSchema,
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
        .send(await athleteRecords(deps, actor, request.params.id, request.query.origin));
    },
  );

  app.get(
    '/athletes/:id/marks',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Mark history of one athlete, with the chart series of one discipline',
        params: athleteIdParamsSchema,
        querystring: marksQuerySchema,
        // 404: athlete_not_found.
        response: {
          200: athleteMarksSchema,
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
        .send(await athleteMarks(deps, actor, request.params.id, request.query));
    },
  );

  app.put(
    '/athletes/:id/record-highlights',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Choose the disciplines highlighted on the profile',
        params: athleteIdParamsSchema,
        body: highlightsBodySchema,
        // 400 codes: validation_failed, discipline_not_found. 403: forbidden (a coach).
        // 404: athlete_not_found. 409: discipline_inactive.
        response: { 200: highlightsSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const chosen = await setRecordHighlights(
        deps,
        actor,
        request.params.id,
        request.body.disciplineIds,
      );
      return reply.code(200).send(chosen);
    },
  );

  app.post(
    '/athletes/:id/personal-marks',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Add a personal mark of a training or a competition outside the system',
        params: athleteIdParamsSchema,
        body: createPersonalMarkBodySchema,
        // 400 codes: validation_failed, invalid_mark, invalid_wind, date_in_future,
        // competition_name_required, discipline_not_found. 404: athlete_not_found.
        // 409: discipline_inactive.
        response: { 201: personalMarkSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const mark = await createPersonalMark(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(201).send(mark);
    },
  );

  app.patch(
    '/personal-marks/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Change a personal mark: only what is sent; null clears',
        params: personalMarkIdParamsSchema,
        body: updatePersonalMarkBodySchema,
        // 400 codes: as the creation. 403: mark_staff_entered. 404: personal_mark_not_found.
        // 409: discipline_inactive.
        response: { 200: personalMarkSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const mark = await editPersonalMark(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(mark);
    },
  );

  app.delete(
    '/personal-marks/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Delete a personal mark',
        params: personalMarkIdParamsSchema,
        // 403: mark_staff_entered. 404: personal_mark_not_found.
        response: { 204: z.undefined().describe('No content'), ...writeErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await removePersonalMark(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  app.put(
    '/feedback/:feedbackId/items/:itemId/sets/:setNumber/review',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Exclude or correct one training repetition in the records; the answer stays',
        params: reviewParamsSchema,
        body: putReviewBodySchema,
        // 400 codes: validation_failed, invalid_mark. 403: forbidden (the family).
        // 404: training_mark_not_found. 409: training_mark_changed.
        response: { 200: trainingMarkReviewSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const review = await reviewTrainingMark(deps, actor, request.params, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(review);
    },
  );

  app.delete(
    '/feedback/:feedbackId/items/:itemId/sets/:setNumber/review',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Undo the review of one training repetition',
        params: reviewParamsSchema,
        // 403: forbidden (the family). 404: training_mark_not_found,
        // training_mark_review_not_found.
        response: {
          204: z.undefined().describe('No content'),
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await removeTrainingMarkReview(deps, actor, request.params, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  return Promise.resolve();
};

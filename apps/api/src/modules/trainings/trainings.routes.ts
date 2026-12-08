import {
  validatorCompiler as zodValidator,
  type FastifyPluginAsyncZod,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import {
  createTrainingBodySchema,
  putItemDisciplineBodySchema,
  putTrainingContentBodySchema,
  putTrainingPdfBodySchema,
  trainingIdParamsSchema,
  trainingItemParamsSchema,
  trainingItemSchema,
  trainingListQuerySchema,
  trainingListSchema,
  trainingPdfContentSchema,
  trainingSchema,
  updateTrainingBodySchema,
} from './trainings.schemas.js';
import {
  createTraining,
  deleteTraining,
  duplicateTraining,
  getTraining,
  linkItemDiscipline,
  listTrainings,
  putTrainingContent,
  putTrainingPdf,
  trainingPdfFileId,
  updateTraining,
  type TrainingsDeps,
} from './trainings.service.js';
import { MAX_CONCURRENT_PDF_UPLOADS, readPdf } from './trainings.upload.js';

export interface TrainingsRoutesOptions {
  db: Db;
  now: () => Date;
}

const tags = ['trainings'];

/** Every refusal a route on one training can answer; each route adds its own 2xx and 409. */
const trainingErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

/**
 * The trainings library (M5 spec §5, M5-D5, D6, D11, D15, D19): content only; who and when lives
 * in assignments. Every route needs a session; the service checks `can()` on the loaded training
 * and its owner. A training the caller may not read answers 404, one they may read but not change
 * answers 403. Non-GET requests also pass the Origin check (M3-D4).
 */
export const trainingsRoutes: FastifyPluginAsyncZod<TrainingsRoutesOptions> = (
  app,
  { db, now },
) => {
  const deps: TrainingsDeps = {
    db,
    now,
    files: app.files,
    // One counter per app: the memory it protects is this process's.
    pdfSlots: new SubmissionSlots(MAX_CONCURRENT_PDF_UPLOADS),
  };

  app.get(
    '/trainings',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List the trainings library, with owner name, mode and whether it is in use',
        querystring: trainingListQuerySchema,
        response: {
          200: trainingListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listTrainings(deps, actor, request.query));
    },
  );

  app.post(
    '/trainings',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Create a training owned by the calling coach, with its content',
        body: createTrainingBodySchema,
        // 403 code coach_role_required: only the coach role creates (M5-D5).
        response: {
          201: trainingSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const training = await createTraining(deps, actor, request.body, { ip: request.ip });
      return reply.code(201).send(training);
    },
  );

  app.get(
    '/trainings/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Read a training with its blocks and items in order',
        params: trainingIdParamsSchema,
        response: {
          200: trainingSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getTraining(deps, actor, request.params.id));
    },
  );

  app.patch(
    '/trainings/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Change the title, goal and notes of a training',
        params: trainingIdParamsSchema,
        body: updateTrainingBodySchema,
        response: { 200: trainingSchema, ...trainingErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const training = await updateTraining(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(training);
    },
  );

  app.put(
    '/trainings/:id/content',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Replace the mode, blocks and items of a training nobody answered yet',
        params: trainingIdParamsSchema,
        body: putTrainingContentBodySchema,
        // 400 codes: discipline_not_found, discipline_not_linkable,
        // discipline_measurement_mismatch. 409: training_has_feedback (M5-D6),
        // discipline_inactive (M7-D21).
        response: { 200: trainingSchema, ...trainingErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const training = await putTrainingContent(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(training);
    },
  );

  app.put(
    '/trainings/:id/items/:itemId/discipline',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Link an exercise to the discipline its marks count for; also after the lock',
        params: trainingItemParamsSchema,
        body: putItemDisciplineBodySchema,
        // 400 codes: discipline_not_found, discipline_not_linkable,
        // discipline_measurement_mismatch. 404: training_not_found, training_item_not_found.
        // 409: discipline_inactive (M7-D21).
        response: { 200: trainingItemSchema, ...trainingErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { id, itemId } = request.params;
      const item = await linkItemDiscipline(deps, actor, id, itemId, request.body.disciplineId, {
        ip: request.ip,
      });
      return reply.code(200).send(item);
    },
  );

  app.put(
    '/trainings/:id/pdf',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Upload the PDF of a training nobody answered yet (the previous file is kept)',
        consumes: ['multipart/form-data'],
        params: trainingIdParamsSchema,
        body: putTrainingPdfBodySchema,
        // 400 codes: invalid_pdf, file_type_not_allowed. 409: training_has_feedback. 413:
        // file_too_large. 429: every upload slot is taken (MAX_CONCURRENT_PDF_UPLOADS).
        response: {
          200: trainingSchema,
          ...trainingErrors,
          409: errorResponseSchema,
          413: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
      // The handler reads the one file part itself, after the permission check; the body schema
      // only documents it. The params (the only other part) are still validated.
      validatorCompiler: ({ httpPart, method, url }) =>
        httpPart === 'body'
          ? (data: unknown) => ({ value: data })
          : zodValidator({ schema: trainingIdParamsSchema, httpPart, method, url }),
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const training = await putTrainingPdf(
        deps,
        actor,
        request.params.id,
        () => readPdf(request),
        { ip: request.ip },
      );
      return reply.code(200).send(training);
    },
  );

  app.get(
    '/trainings/:id/pdf',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Download a training's PDF",
        params: trainingIdParamsSchema,
        produces: ['application/pdf'],
        // 404 codes: training_not_found, pdf_not_found.
        response: {
          200: trainingPdfContentSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const fileId = await trainingPdfFileId(deps, actor, request.params.id);
      return app.files.sendFile(reply, fileId);
    },
  );

  app.post(
    '/trainings/:id/duplicate',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Duplicate a training into a new one owned by the calling coach',
        params: trainingIdParamsSchema,
        response: { 201: trainingSchema, ...trainingErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const copy = await duplicateTraining(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(201).send(copy);
    },
  );

  app.delete(
    '/trainings/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Delete a training that was never assigned',
        params: trainingIdParamsSchema,
        // 409 code training_in_use (M5-D19).
        response: {
          204: z.undefined().describe('No content'),
          ...trainingErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await deleteTraining(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  return Promise.resolve();
};

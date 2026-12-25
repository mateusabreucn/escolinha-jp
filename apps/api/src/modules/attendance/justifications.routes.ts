import {
  validatorCompiler as zodValidator,
  type FastifyPluginAsyncZod,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { athleteIdParamsSchema } from '../athletes/athletes.schemas.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import {
  attendanceJustificationListSchema,
  attendanceJustificationSchema,
  decisionBodySchema,
  justificationFileContentSchema,
  justificationIdParamsSchema,
  justificationQueueQuerySchema,
  submitJustificationBodySchema,
} from './justifications.schemas.js';
import {
  cancelJustification,
  decideJustification,
  justificationFileId,
  justificationQueue,
  listAthleteJustifications,
  submitJustification,
  type JustificationsDeps,
} from './justifications.service.js';
import {
  MAX_CONCURRENT_JUSTIFICATION_UPLOADS,
  readJustification,
} from './justifications.upload.js';

export interface JustificationsRoutesOptions {
  db: Db;
  now: () => Date;
}

const tags = ['attendance'];
const noContent = z.undefined().describe('No content');

const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

/**
 * Justifications of absence (M6-D14, D19; M6 spec §5). Every route needs a session; the service
 * checks `can()` on the loaded athlete or justification, and anyone who may not read the athlete's
 * justifications gets 404, as for one that does not exist. The reason, the note and the file are
 * health tier: never in a log or an error message. Non-GET requests also pass the Origin check.
 */
export const justificationsRoutes: FastifyPluginAsyncZod<JustificationsRoutesOptions> = (
  app,
  { db, now },
) => {
  const deps: JustificationsDeps = {
    db,
    now,
    files: app.files,
    // One counter per app: the memory it protects is this process's.
    uploadSlots: new SubmissionSlots(MAX_CONCURRENT_JUSTIFICATION_UPLOADS),
  };

  // Health data of minors: never stored by a browser or proxy cache. The file keeps the
  // `private, no-store` that sendFile sets.
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.post(
    '/athletes/:id/attendance/justifications',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Submit a justification of absence, with an optional attachment',
        consumes: ['multipart/form-data'],
        params: athleteIdParamsSchema,
        body: submitJustificationBodySchema,
        // 400: invalid_justification, invalid_justification_period, file_too_large,
        // file_type_not_allowed. 404 athlete_not_found (also to outsiders). 409
        // attendance_month_closed. 429: every upload slot is taken.
        response: {
          201: attendanceJustificationSchema,
          ...errors,
          409: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
      // The handler reads the parts itself, after the permission check; the body schema only
      // documents them. The params are still validated.
      validatorCompiler: ({ httpPart, method, url }) =>
        httpPart === 'body'
          ? (data: unknown) => ({ value: data })
          : zodValidator({ schema: athleteIdParamsSchema, httpPart, method, url }),
    },
    async (request, reply) => {
      const { actor, reloadActor } = sessionOf(request);
      const created = await submitJustification(
        deps,
        actor,
        request.params.id,
        () => readJustification(request),
        reloadActor,
        { ip: request.ip },
      );
      return reply.code(201).send(created);
    },
  );

  app.get(
    '/athletes/:id/attendance/justifications',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "List an athlete's justifications of absence, newest first",
        params: athleteIdParamsSchema,
        // 404 athlete_not_found, also to anyone who may not read them.
        response: { 200: attendanceJustificationListSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listAthleteJustifications(deps, actor, request.params.id));
    },
  );

  app.get(
    '/attendance/justifications',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List the justifications the caller may decide, oldest first',
        querystring: justificationQueueQuerySchema,
        // 403 to anyone who does not open the attendance report (staff and coaches do).
        response: {
          200: attendanceJustificationListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await justificationQueue(deps, actor, request.query.status));
    },
  );

  app.post(
    '/attendance/justifications/:id/decision',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Accept or refuse a justification of absence',
        params: justificationIdParamsSchema,
        body: decisionBodySchema,
        // 403: a reader who does not decide. 404 justification_not_found (also to outsiders).
        // 409: justification_cancelled, attendance_month_closed (deciding again after the close).
        response: { 200: attendanceJustificationSchema, ...errors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const decided = await decideJustification(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(decided);
    },
  );

  app.delete(
    '/attendance/justifications/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Cancel your own pending justification of absence',
        params: justificationIdParamsSchema,
        // 403: not the submitter. 404 justification_not_found (also to anyone who no longer reads
        // the athlete). 409: justification_decided, justification_cancelled.
        response: { 204: noContent, ...errors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await cancelJustification(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  app.get(
    '/attendance/justifications/:id/file',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Download a justification's attachment",
        params: justificationIdParamsSchema,
        produces: ['application/pdf', 'image/jpeg', 'image/png'],
        // 404: justification_not_found (also to outsiders), justification_file_not_found.
        response: { 200: justificationFileContentSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const fileId = await justificationFileId(deps, actor, request.params.id);
      return app.files.sendFile(reply, fileId);
    },
  );

  return Promise.resolve();
};

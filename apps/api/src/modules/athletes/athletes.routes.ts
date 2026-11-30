import {
  validatorCompiler as zodValidator,
  type FastifyPluginAsyncZod,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { localDay } from '../enrollments/enrollments.service.js';
import { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import {
  addModalityBodySchema,
  athleteHistoryQuerySchema,
  athleteHistorySchema,
  athleteIdParamsSchema,
  athleteListQuerySchema,
  athleteListSchema,
  athleteHealthSchema,
  athleteModalityParamsSchema,
  athletePhotoContentSchema,
  athleteProfileSchema,
  athleteSocioeconomicSchema,
  createUpdateAthleteBodySchema,
  putAthleteHealthBodySchema,
  putAthletePhotoBodySchema,
  putAthleteSocioeconomicBodySchema,
  setLevelBodySchema,
  setStatusBodySchema,
} from './athletes.schemas.js';
import {
  addAthleteModality,
  athleteHistory,
  athletePhotoFileId,
  endAthleteModalityToday,
  getAthlete,
  getAthleteHealth,
  getAthleteSocioeconomic,
  listAthletes,
  putAthleteHealth,
  putAthletePhoto,
  putAthleteSocioeconomic,
  setAthleteLevel,
  setAthleteStatus,
  updateAthleteProfile,
  type AthletesDeps,
} from './athletes.service.js';
import { MAX_CONCURRENT_PHOTO_UPLOADS, readPhoto } from './athletes.upload.js';

export interface AthletesRoutesOptions {
  db: Db;
  /** The clock for the category's reference year and today's date; tests pass a fixed one. */
  now: () => Date;
}

/** Every refusal a route on one athlete can answer; each route adds its own 2xx and 409. */
const athleteErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

/**
 * The athlete profile (M4 spec §5, M4-D14 to D16): the list, personal and sport data, locked
 * fields, level, modalities, status and history; and the sensitive tiers, each on its own route
 * (M4-D15): health, socioeconomic data and the photo. Every route needs a session; the service checks
 * `can()` on the loaded athlete. Non-GET requests also pass the Origin check (M3-D4).
 */
export const athletesRoutes: FastifyPluginAsyncZod<AthletesRoutesOptions> = (app, { db, now }) => {
  const deps: AthletesDeps = {
    db,
    now,
    files: app.files,
    // One counter per app: the memory it protects is this process's.
    photoSlots: new SubmissionSlots(MAX_CONCURRENT_PHOTO_UPLOADS),
  };
  const updateBodySchema = createUpdateAthleteBodySchema(() => localDay(now()));

  // Minors' personal, health and socioeconomic data: never stored by a browser or proxy cache.
  // The photo keeps the `private, no-store` that sendFile sets.
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/athletes',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: 'List athletes, with search, filters and the computed category',
        querystring: athleteListQuerySchema,
        response: {
          200: athleteListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listAthletes(deps, actor, request.query));
    },
  );

  app.get(
    '/athletes/:id',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Get an athlete's personal and sport data",
        params: athleteIdParamsSchema,
        response: { 200: athleteProfileSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getAthlete(deps, actor, request.params.id));
    },
  );

  app.patch(
    '/athletes/:id',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Update an athlete's personal data (CPF and birth date: management only)",
        params: athleteIdParamsSchema,
        body: updateBodySchema,
        // 403 codes: forbidden, locked_field. 409: cpf_in_use.
        response: { 200: athleteProfileSchema, ...athleteErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const profile = await updateAthleteProfile(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(profile);
    },
  );

  app.put(
    '/athletes/:id/level',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Set an athlete's technical level, keeping its history",
        params: athleteIdParamsSchema,
        body: setLevelBodySchema,
        response: { 200: athleteProfileSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const profile = await setAthleteLevel(
        deps,
        actor,
        request.params.id,
        request.body.technicalLevelId,
        { ip: request.ip },
      );
      return reply.code(200).send(profile);
    },
  );

  app.post(
    '/athletes/:id/modalities',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: 'Start a modality for an athlete today',
        params: athleteIdParamsSchema,
        body: addModalityBodySchema,
        // 409: modality_already_active.
        response: { 201: athleteProfileSchema, ...athleteErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const profile = await addAthleteModality(
        deps,
        actor,
        request.params.id,
        request.body.modalityId,
        { ip: request.ip },
      );
      return reply.code(201).send(profile);
    },
  );

  app.post(
    '/athletes/:id/modalities/:modalityId/end',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "End an athlete's current modality today, keeping its history",
        params: athleteModalityParamsSchema,
        // 404 codes: not_found (the athlete), modality_not_active.
        response: { 200: athleteProfileSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const profile = await endAthleteModalityToday(
        deps,
        actor,
        request.params.id,
        request.params.modalityId,
        { ip: request.ip },
      );
      return reply.code(200).send(profile);
    },
  );

  app.put(
    '/athletes/:id/status',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Set an athlete's status (active, on leave, inactive)",
        params: athleteIdParamsSchema,
        body: setStatusBodySchema,
        response: { 200: athleteProfileSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const profile = await setAthleteStatus(deps, actor, request.params.id, request.body.status, {
        ip: request.ip,
      });
      return reply.code(200).send(profile);
    },
  );

  app.get(
    '/athletes/:id/health',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Get an athlete's health data (blood type, allergies, notes, emergency contact)",
        params: athleteIdParamsSchema,
        response: { 200: athleteHealthSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getAthleteHealth(deps, actor, request.params.id));
    },
  );

  app.put(
    '/athletes/:id/health',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Replace an athlete's health data",
        params: athleteIdParamsSchema,
        body: putAthleteHealthBodySchema,
        response: { 200: athleteHealthSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const health = await putAthleteHealth(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(health);
    },
  );

  app.get(
    '/athletes/:id/socioeconomic',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Get an athlete's socioeconomic data (never coaches)",
        params: athleteIdParamsSchema,
        response: { 200: athleteSocioeconomicSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getAthleteSocioeconomic(deps, actor, request.params.id));
    },
  );

  app.put(
    '/athletes/:id/socioeconomic',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Replace an athlete's socioeconomic data",
        params: athleteIdParamsSchema,
        body: putAthleteSocioeconomicBodySchema,
        response: { 200: athleteSocioeconomicSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const data = await putAthleteSocioeconomic(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(data);
    },
  );

  app.put(
    '/athletes/:id/photo',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Set an athlete's photo (the previous file is kept)",
        consumes: ['multipart/form-data'],
        params: athleteIdParamsSchema,
        body: putAthletePhotoBodySchema,
        // 400 codes: invalid_photo, file_too_large, file_type_not_allowed. 429: every upload
        // slot is taken (MAX_CONCURRENT_PHOTO_UPLOADS).
        response: {
          204: z.undefined().describe('No content'),
          ...athleteErrors,
          429: errorResponseSchema,
        },
      },
      // The handler reads the one file part itself, after the permission check; the body schema
      // only documents it. The params (the only other part) are still validated.
      validatorCompiler: ({ httpPart, method, url }) =>
        httpPart === 'body'
          ? (data: unknown) => ({ value: data })
          : zodValidator({ schema: athleteIdParamsSchema, httpPart, method, url }),
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await putAthletePhoto(deps, actor, request.params.id, () => readPhoto(request), {
        ip: request.ip,
      });
      return reply.code(204).send();
    },
  );

  app.get(
    '/athletes/:id/photo',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Download an athlete's photo",
        params: athleteIdParamsSchema,
        produces: ['image/jpeg', 'image/png', 'image/webp'],
        // 404 codes: not_found (the athlete), photo_not_found.
        response: { 200: athletePhotoContentSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const fileId = await athletePhotoFileId(deps, actor, request.params.id);
      return app.files.sendFile(reply, fileId);
    },
  );

  app.get(
    '/athletes/:id/history',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: 'List the audit history of an athlete, its person and guardian links',
        params: athleteIdParamsSchema,
        querystring: athleteHistoryQuerySchema,
        response: { 200: athleteHistorySchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply
        .code(200)
        .send(await athleteHistory(deps, actor, request.params.id, request.query));
    },
  );

  return Promise.resolve();
};

import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { localDay } from '../enrollments/enrollments.service.js';
import {
  addModalityBodySchema,
  athleteHistoryQuerySchema,
  athleteHistorySchema,
  athleteIdParamsSchema,
  athleteListQuerySchema,
  athleteListSchema,
  athleteModalityParamsSchema,
  athleteProfileSchema,
  createUpdateAthleteBodySchema,
  setLevelBodySchema,
  setStatusBodySchema,
} from './athletes.schemas.js';
import {
  addAthleteModality,
  athleteHistory,
  endAthleteModalityToday,
  getAthlete,
  listAthletes,
  setAthleteLevel,
  setAthleteStatus,
  updateAthleteProfile,
  type AthletesDeps,
} from './athletes.service.js';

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
 * fields, level, modalities, status and history. Every route needs a session; the service checks
 * `can()` on the loaded athlete. Non-GET requests also pass the Origin check (M3-D4).
 */
export const athletesRoutes: FastifyPluginAsyncZod<AthletesRoutesOptions> = (app, { db, now }) => {
  const deps: AthletesDeps = { db, now };
  const updateBodySchema = createUpdateAthleteBodySchema(() => localDay(now()));

  // Minors' personal data: never stored by a browser or proxy cache.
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

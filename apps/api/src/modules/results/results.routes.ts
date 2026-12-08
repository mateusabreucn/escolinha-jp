import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { eventIdParamsSchema, participationIdParamsSchema } from '../events/events.schemas.js';
import {
  competitionResultSchema,
  createResultBodySchema,
  eventResultsSchema,
  resultIdParamsSchema,
  updateResultBodySchema,
} from './results.schemas.js';
import {
  createResult,
  editResult,
  listEventResults,
  removeResult,
  type ResultsDeps,
} from './results.service.js';

export interface ResultsRoutesOptions {
  db: Db;
  now: () => Date;
}

const tags = ['results'];

/** 404 also stands for what the caller may not see. */
const writeErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
};

/**
 * Competition results (M7 spec §5, M7-D17, D18, D27). Every route needs a session; non-GET
 * requests also pass the Origin check.
 */
export const resultsRoutes: FastifyPluginAsyncZod<ResultsRoutesOptions> = (app, { db, now }) => {
  const deps: ResultsDeps = { db, now };

  // Minors' results: never kept by a browser or proxy cache.
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/events/:id/results',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "The event's results by athlete name and phase; a family gets its own athletes'",
        params: eventIdParamsSchema,
        response: {
          200: eventResultsSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listEventResults(deps, actor, request.params.id));
    },
  );

  app.post(
    '/participations/:id/results',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Record a competition result of a participation, per discipline and phase',
        params: participationIdParamsSchema,
        body: createResultBodySchema,
        // 400 codes: validation_failed, invalid_mark, invalid_wind, result_status_conflict,
        // discipline_not_found, category_not_found. 404: participation_not_found.
        // 409: event_cancelled, event_not_started, discipline_inactive, result_exists.
        response: { 201: competitionResultSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await createResult(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(201).send(result);
    },
  );

  app.patch(
    '/competition-results/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Change a competition result: only what is sent; null clears',
        params: resultIdParamsSchema,
        body: updateResultBodySchema,
        // 400 codes: as the creation. 403: result_staff_entered. 404: result_not_found.
        // 409: as the creation.
        response: { 200: competitionResultSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await editResult(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(result);
    },
  );

  app.delete(
    '/competition-results/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Delete a competition result',
        params: resultIdParamsSchema,
        // 403: result_staff_entered. 404: result_not_found.
        // 409: event_cancelled, event_not_started.
        response: { 204: z.undefined().describe('No content'), ...writeErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await removeResult(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  return Promise.resolve();
};

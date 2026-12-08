import {
  validatorCompiler as zodValidator,
  type FastifyPluginAsyncZod,
} from 'fastify-type-provider-zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema, HttpError } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import { readSingleFile } from '../files/files.multipart.js';
import {
  participationIdParamsSchema,
  reviewBodySchema,
  reviewQueueQuerySchema,
  travelAuthorizationFileSchema,
  travelAuthorizationIdParamsSchema,
  travelAuthorizationQueueSchema,
  travelAuthorizationSummarySchema,
  travelAuthorizationVersionSchema,
  uploadBodySchema,
} from './travel-authorizations.schemas.js';
import {
  authorizationFileId,
  authorizationSummary,
  reviewAuthorization,
  reviewQueue,
  uploadAuthorization,
  type TravelAuthorizationsDeps,
} from './travel-authorizations.service.js';

export interface TravelAuthorizationsRoutesOptions {
  db: Db;
  now: () => Date;
}

/** The most signed terms read into memory at once, across every user, like the other uploads. */
export const MAX_CONCURRENT_TRAVEL_AUTHORIZATION_UPLOADS = 3;

const invalidFile = () =>
  new HttpError(
    400,
    'invalid_file',
    'Envie a autorização assinada em um arquivo PDF, JPEG ou PNG.',
  );

const tags = ['travel-authorizations'];

/** Every refusal of a route on one participation or version; each route adds its own. */
const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

/**
 * Travel authorizations (M7 spec §5, M7-D11): the signed term of a minor's trip. Every route needs
 * a session; the service checks `can()` on the loaded participation. Coaches never read or send
 * one (403); who does not see the participation gets 404. Non-GET requests also pass the Origin
 * check.
 */
export const travelAuthorizationsRoutes: FastifyPluginAsyncZod<
  TravelAuthorizationsRoutesOptions
> = (app, { db, now }) => {
  const deps: TravelAuthorizationsDeps = {
    db,
    now,
    files: app.files,
    // One counter per app: the memory it protects is this process's.
    uploadSlots: new SubmissionSlots(MAX_CONCURRENT_TRAVEL_AUTHORIZATION_UPLOADS),
    log: app.log,
  };

  // Minors' signed documents and their metadata: never stored by a browser or proxy cache. The
  // file keeps the `private, no-store` that sendFile sets.
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.post(
    '/participations/:id/travel-authorizations',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Send the signed travel authorization of a participation as a new version',
        consumes: ['multipart/form-data'],
        params: participationIdParamsSchema,
        body: uploadBodySchema,
        // 400 codes: invalid_file, file_too_large, file_type_not_allowed.
        // 403: travel_authorization_guardian_only. 404: participation_not_found.
        // 409: event_cancelled, travel_authorization_not_required, travel_authorization_closed,
        // travel_authorization_under_review, travel_authorization_approved.
        // 429: every upload slot is taken (MAX_CONCURRENT_TRAVEL_AUTHORIZATION_UPLOADS).
        response: {
          201: travelAuthorizationVersionSchema,
          ...errors,
          409: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
      // The handler reads the one file part itself, after the permission check; the body schema
      // only documents it. The params are still validated.
      validatorCompiler: ({ httpPart, method, url }) =>
        httpPart === 'body'
          ? (data: unknown) => ({ value: data })
          : zodValidator({ schema: participationIdParamsSchema, httpPart, method, url }),
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const created = await uploadAuthorization(
        deps,
        actor,
        request.params.id,
        () => readSingleFile(request, 'travel_authorization', invalidFile),
        { ip: request.ip },
      );
      return reply.code(201).send(created);
    },
  );

  app.get(
    '/participations/:id/travel-authorizations',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Read the travel authorization of a participation and its versions',
        params: participationIdParamsSchema,
        // 403: any coach. 404: participation_not_found.
        response: { 200: travelAuthorizationSummarySchema, ...errors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await authorizationSummary(deps, actor, request.params.id));
    },
  );

  app.get(
    '/travel-authorizations',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List the travel authorizations waiting for review, oldest first',
        querystring: reviewQueueQuerySchema,
        response: {
          200: travelAuthorizationQueueSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await reviewQueue(deps, actor));
    },
  );

  app.get(
    '/travel-authorizations/:id/file',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Download a version of a signed travel authorization',
        params: travelAuthorizationIdParamsSchema,
        produces: ['application/pdf', 'image/jpeg', 'image/png'],
        // 403: any coach. 404: travel_authorization_not_found.
        response: { 200: travelAuthorizationFileSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const fileId = await authorizationFileId(deps, actor, request.params.id);
      return app.files.sendFile(reply, fileId);
    },
  );

  app.post(
    '/travel-authorizations/:id/review',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Approve a travel authorization or ask for a new upload',
        params: travelAuthorizationIdParamsSchema,
        body: reviewBodySchema,
        // 404: travel_authorization_not_found. 409: event_cancelled,
        // travel_authorization_not_latest, travel_authorization_decided.
        response: { 200: travelAuthorizationVersionSchema, ...errors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const reviewed = await reviewAuthorization(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(reviewed);
    },
  );

  return Promise.resolve();
};

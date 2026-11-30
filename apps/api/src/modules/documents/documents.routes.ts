import {
  validatorCompiler as zodValidator,
  type FastifyPluginAsyncZod,
} from 'fastify-type-provider-zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { athleteIdParamsSchema } from '../athletes/athletes.schemas.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import {
  documentFileContentSchema,
  documentFolderSchema,
  documentIdParamsSchema,
  documentVersionSchema,
  requestResubmissionBodySchema,
  reviewQueueQuerySchema,
  reviewQueueSchema,
  uploadDocumentBodySchema,
} from './documents.schemas.js';
import {
  approveDocument,
  documentFileId,
  getFolder,
  requestResubmission,
  reviewQueue,
  uploadDocument,
  type DocumentsDeps,
} from './documents.service.js';
import { MAX_CONCURRENT_DOCUMENT_UPLOADS, readDocument } from './documents.upload.js';

export interface DocumentsRoutesOptions {
  db: Db;
  /** The clock for today's date in Rio Verde; tests pass a fixed one. */
  now: () => Date;
}

/** Every refusal a documents route can answer; each route adds its own 2xx, 409 and 429. */
const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

/**
 * The athlete's digital folder (M4-16, system spec §4.4): the folder and uploads (the athlete,
 * linked guardians and staff; 404 to anyone else), downloads streamed after the same check
 * (M4-D4), and the review (management and admin; 403 to anyone else). Every route needs a
 * session; non-GET requests also pass the Origin check (M3-D4).
 */
export const documentsRoutes: FastifyPluginAsyncZod<DocumentsRoutesOptions> = (
  app,
  { db, now },
) => {
  const deps: DocumentsDeps = {
    db,
    now,
    files: app.files,
    // One counter per app: the memory it protects is this process's.
    uploadSlots: new SubmissionSlots(MAX_CONCURRENT_DOCUMENT_UPLOADS),
  };

  // Minors' identity documents and their metadata: never stored by a browser or proxy cache. The
  // file keeps the `private, no-store` that sendFile sets.
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/athletes/:id/documents',
    {
      onRequest: requireSession,
      schema: {
        tags: ['documents'],
        summary: "Get an athlete's document folder",
        params: athleteIdParamsSchema,
        response: { 200: documentFolderSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getFolder(deps, actor, request.params.id));
    },
  );

  app.post(
    '/athletes/:id/documents',
    {
      onRequest: requireSession,
      schema: {
        tags: ['documents'],
        summary: "Upload a new version of a document to an athlete's folder",
        consumes: ['multipart/form-data'],
        params: athleteIdParamsSchema,
        body: uploadDocumentBodySchema,
        // 400 codes: invalid_document, invalid_document_type, file_too_large,
        // file_type_not_allowed. 409 version_conflict. 429: every upload slot is taken.
        response: {
          201: documentVersionSchema,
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
      const { actor } = sessionOf(request);
      const created = await uploadDocument(
        deps,
        actor,
        request.params.id,
        () => readDocument(request),
        { ip: request.ip },
      );
      return reply.code(201).send(created);
    },
  );

  app.get(
    '/documents/review-queue',
    {
      onRequest: requireSession,
      schema: {
        tags: ['documents'],
        summary: 'List the documents waiting for review, oldest first',
        querystring: reviewQueueQuerySchema,
        response: {
          200: reviewQueueSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await reviewQueue(deps, actor, request.query));
    },
  );

  app.get(
    '/documents/:id/file',
    {
      onRequest: requireSession,
      schema: {
        tags: ['documents'],
        summary: 'Download a document version',
        params: documentIdParamsSchema,
        produces: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
        // 404 document_not_found, also when the caller may not see the athlete's folder.
        response: { 200: documentFileContentSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const fileId = await documentFileId(deps, actor, request.params.id);
      return app.files.sendFile(reply, fileId);
    },
  );

  app.post(
    '/documents/:id/approve',
    {
      onRequest: requireSession,
      schema: {
        tags: ['documents'],
        summary: 'Approve the latest version of a document',
        params: documentIdParamsSchema,
        // 409 codes: not_latest_version, already_reviewed.
        response: { 200: documentVersionSchema, ...errors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const approved = await approveDocument(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(200).send(approved);
    },
  );

  app.post(
    '/documents/:id/request-resubmission',
    {
      onRequest: requireSession,
      schema: {
        tags: ['documents'],
        summary: 'Ask the family to send a document again',
        params: documentIdParamsSchema,
        body: requestResubmissionBodySchema,
        // 409 codes: not_latest_version, already_reviewed.
        response: { 200: documentVersionSchema, ...errors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const updated = await requestResubmission(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(updated);
    },
  );

  return Promise.resolve();
};

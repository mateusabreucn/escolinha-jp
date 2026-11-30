import rateLimit from '@fastify/rate-limit';
import { createEnrollmentFormSchema } from '@escolinha/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema, rateLimited } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import {
  approvalPreviewSchema,
  enrollmentApprovalSchema,
  enrollmentDetailSchema,
  enrollmentFileContentSchema,
  enrollmentFileParamsSchema,
  enrollmentIdParamsSchema,
  enrollmentListQuerySchema,
  enrollmentListSchema,
  enrollmentOptionsSchema,
  enrollmentProtocolSchema,
  rejectEnrollmentBodySchema,
  submitEnrollmentBodySchema,
} from './enrollments.schemas.js';
import {
  approvalPreview,
  approveEnrollment,
  authorizeEnrollmentFile,
  enrollmentOptions,
  getEnrollment,
  listEnrollments,
  rejectEnrollment,
  startReview,
  submitEnrollment,
  updateEnrollmentSnapshot,
  type EnrollmentsDeps,
} from './enrollments.service.js';
import {
  MAX_CONCURRENT_SUBMISSIONS,
  MAX_SNAPSHOT_BYTES,
  readSubmission,
  SubmissionSlots,
} from './enrollments.upload.js';

export interface EnrollmentsRoutesOptions {
  db: Db;
  /** The clock for the protocol year and the form's date rules; tests pass a fixed one. */
  now: () => Date;
}

// M4-D2, raised by M4-D27: 30 submissions per hour per IP, refused ones included. The memory of
// the uploads being read is bounded separately, across all IPs, by MAX_CONCURRENT_SUBMISSIONS.
const SUBMIT_PER_IP = { max: 30, timeWindow: 60 * 60_000 };

/** Every refusal a queue route on one enrollment can answer; each route adds its own 2xx. */
const enrollmentErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

/**
 * The public enrollment form (M4-D1, D2, D3) and the management queue (M4-D11). Queue routes need
 * a session; the service checks `can()`. Non-GET requests also pass the Origin check (M3-D4).
 */
export const enrollmentsRoutes: FastifyPluginAsyncZod<EnrollmentsRoutesOptions> = async (
  app,
  { db, now },
) => {
  // In memory, like the auth limits: one API instance, keyed on the real client IP (DEV-83).
  await app.register(rateLimit, { global: false, errorResponseBuilder: () => rateLimited() });

  const formSchema = createEnrollmentFormSchema(now);
  const deps: EnrollmentsDeps = { db, files: app.files, now, formSchema };
  // One counter per app: the memory it protects is this process's.
  const submissionSlots = new SubmissionSlots(MAX_CONCURRENT_SUBMISSIONS);

  // Minors' personal, health and socioeconomic data: never stored by a browser or proxy cache.
  // A file response keeps the `private, no-store` that sendFile sets.
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/public/enrollment-options',
    {
      schema: {
        tags: ['enrollments'],
        summary: 'Options of the public enrollment form',
        response: { 200: enrollmentOptionsSchema },
      },
    },
    async (_request, reply) => reply.code(200).send(await enrollmentOptions(db)),
  );

  app.post(
    '/public/enrollments',
    {
      config: { rateLimit: SUBMIT_PER_IP },
      // The handler reads the parts itself; the schema only documents them.
      validatorCompiler: () => (data: unknown) => ({ value: data }),
      schema: {
        tags: ['enrollments'],
        summary: 'Submit the public enrollment form, with its documents',
        consumes: ['multipart/form-data'],
        body: submitEnrollmentBodySchema(formSchema),
        response: {
          201: enrollmentProtocolSchema,
          400: errorResponseSchema,
          403: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      // Taken before the body is read and freed whatever happens next: success, refusal, a
      // database error or a client that goes away mid-upload.
      if (!submissionSlots.tryAcquire()) throw rateLimited();
      let result: { protocol: string };
      try {
        const submission = await readSubmission(request);
        result = await submitEnrollment(deps, submission, { ip: request.ip });
      } finally {
        submissionSlots.release();
      }
      return reply.code(201).send(result);
    },
  );

  app.get(
    '/enrollments',
    {
      onRequest: requireSession,
      schema: {
        tags: ['enrollments'],
        summary: 'List enrollments, with search and filters',
        querystring: enrollmentListQuerySchema,
        response: {
          200: enrollmentListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listEnrollments(db, actor, request.query));
    },
  );

  app.get(
    '/enrollments/:id',
    {
      onRequest: requireSession,
      schema: {
        tags: ['enrollments'],
        summary: 'Get one enrollment with its snapshot and files',
        params: enrollmentIdParamsSchema,
        response: { 200: enrollmentDetailSchema, ...enrollmentErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getEnrollment(db, actor, request.params.id));
    },
  );

  app.get(
    '/enrollments/:id/files/:fileId',
    {
      onRequest: requireSession,
      schema: {
        tags: ['enrollments'],
        summary: 'Download a document sent with an enrollment',
        params: enrollmentFileParamsSchema,
        produces: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
        response: { 200: enrollmentFileContentSchema, ...enrollmentErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await authorizeEnrollmentFile(db, actor, request.params.id, request.params.fileId);
      return app.files.sendFile(reply, request.params.fileId);
    },
  );

  app.patch(
    '/enrollments/:id',
    {
      onRequest: requireSession,
      bodyLimit: MAX_SNAPSHOT_BYTES,
      schema: {
        tags: ['enrollments'],
        summary: 'Replace the snapshot of an open enrollment',
        params: enrollmentIdParamsSchema,
        body: formSchema,
        response: { 200: enrollmentDetailSchema, ...enrollmentErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const detail = await updateEnrollmentSnapshot(db, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(detail);
    },
  );

  app.post(
    '/enrollments/:id/start-review',
    {
      onRequest: requireSession,
      schema: {
        tags: ['enrollments'],
        summary: 'Start reviewing a pending enrollment',
        params: enrollmentIdParamsSchema,
        response: { 200: enrollmentDetailSchema, ...enrollmentErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const detail = await startReview(db, actor, request.params.id, { ip: request.ip });
      return reply.code(200).send(detail);
    },
  );

  app.post(
    '/enrollments/:id/reject',
    {
      onRequest: requireSession,
      schema: {
        tags: ['enrollments'],
        summary: 'Reject an open enrollment with a reason',
        params: enrollmentIdParamsSchema,
        body: rejectEnrollmentBodySchema,
        response: { 200: enrollmentDetailSchema, ...enrollmentErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const detail = await rejectEnrollment(db, actor, request.params.id, request.body.reason, {
        ip: request.ip,
      });
      return reply.code(200).send(detail);
    },
  );

  app.get(
    '/enrollments/:id/approval-preview',
    {
      onRequest: requireSession,
      schema: {
        tags: ['enrollments'],
        summary: 'Preview what approving an open enrollment would create, link and invite',
        params: enrollmentIdParamsSchema,
        response: { 200: approvalPreviewSchema, ...enrollmentErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await approvalPreview(deps, actor, request.params.id));
    },
  );

  app.post(
    '/enrollments/:id/approve',
    {
      onRequest: requireSession,
      schema: {
        tags: ['enrollments'],
        summary: 'Approve an open enrollment: create the athlete, link guardians, invite logins',
        params: enrollmentIdParamsSchema,
        // 409 codes: invalid_status, already_athlete, minor_without_guardian, email_conflict,
        // approval_conflict.
        response: { 200: enrollmentApprovalSchema, ...enrollmentErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const approval = await approveEnrollment(deps, actor, request.params.id, {
        ip: request.ip,
      });
      return reply.code(200).send(approval);
    },
  );
};

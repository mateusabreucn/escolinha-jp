import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema, HttpError } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import { readSingleFile } from '../files/files.multipart.js';
import { NOOP_SITE_REVALIDATOR, type SiteRevalidator } from '../site/revalidate.js';
import {
  attendanceSettingsSchema,
  competitionSettingsSchema,
  foundationSettingsSchema,
  putTravelTemplateBodySchema,
  travelTemplateContentSchema,
  updateAttendanceSettingsBodySchema,
  updateCompetitionSettingsBodySchema,
  updateFoundationSettingsBodySchema,
} from './settings.schemas.js';
import {
  putTravelTemplate,
  readAttendanceSettings,
  readCompetitionSettings,
  readFoundationSettings,
  travelTemplateFileId,
  updateAttendanceSettingsAs,
  updateCompetitionSettingsAs,
  updateFoundationSettingsAs,
  type CompetitionSettingsDeps,
} from './settings.service.js';

/** The most templates read into memory at once, across every user, like the other uploads. */
export const MAX_CONCURRENT_TEMPLATE_UPLOADS = 3;

const invalidTemplate = () =>
  new HttpError(400, 'invalid_file', 'Envie o modelo em um arquivo PDF.');

export interface SettingsRoutesOptions {
  db: Db;
  siteRevalidator?: SiteRevalidator;
}

const tags = ['settings'];

/**
 * Foundation settings (M6-D23). Every route needs a session; the service checks `can()`: management
 * and admin only, 403 to anyone else. Non-GET requests also pass the Origin check.
 */
export const settingsRoutes: FastifyPluginAsyncZod<SettingsRoutesOptions> = (
  app,
  { db, siteRevalidator = NOOP_SITE_REVALIDATOR },
) => {
  const competitionDeps: CompetitionSettingsDeps = {
    db,
    files: app.files,
    uploadSlots: new SubmissionSlots(MAX_CONCURRENT_TEMPLATE_UPLOADS),
  };

  // Not personal data, but an internal email address: never kept by a browser or proxy cache.
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/settings/attendance',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Read the attendance threshold, minimum days and notice email',
        response: {
          200: attendanceSettingsSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await readAttendanceSettings(db, actor));
    },
  );

  app.patch(
    '/settings/attendance',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Change the attendance threshold, minimum days or notice email',
        body: updateAttendanceSettingsBodySchema,
        response: {
          200: attendanceSettingsSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const settings = await updateAttendanceSettingsAs(
        db,
        actor,
        request.body,
        { ip: request.ip },
        siteRevalidator,
      );
      return reply.code(200).send(settings);
    },
  );

  app.get(
    '/settings/competitions',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Read the club's CBAt code and acronym and the default travel template",
        response: {
          200: competitionSettingsSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await readCompetitionSettings(db, actor));
    },
  );

  app.patch(
    '/settings/competitions',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Change the club's CBAt code or acronym",
        body: updateCompetitionSettingsBodySchema,
        response: {
          200: competitionSettingsSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const settings = await updateCompetitionSettingsAs(
        db,
        actor,
        request.body,
        { ip: request.ip },
        siteRevalidator,
      );
      return reply.code(200).send(settings);
    },
  );

  app.put(
    '/settings/competitions/travel-template',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Upload the default travel authorization template (the previous file is kept)',
        consumes: ['multipart/form-data'],
        body: putTravelTemplateBodySchema,
        // 400 codes: invalid_file, file_too_large, file_type_not_allowed. 429: every upload slot
        // is taken (MAX_CONCURRENT_TEMPLATE_UPLOADS).
        response: {
          200: competitionSettingsSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
      // The handler reads the one file part itself, after the permission check; the body schema
      // only documents it. The route has no other input.
      validatorCompiler: () => (data: unknown) => ({ value: data }),
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const settings = await putTravelTemplate(
        competitionDeps,
        actor,
        () => readSingleFile(request, 'event_authorization_template', invalidTemplate),
        { ip: request.ip },
      );
      return reply.code(200).send(settings);
    },
  );

  app.get(
    '/settings/competitions/travel-template',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Download the default travel authorization template',
        produces: ['application/pdf'],
        // 404 code: template_missing.
        response: {
          200: travelTemplateContentSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return app.files.sendFile(reply, await travelTemplateFileId(db, actor));
    },
  );

  app.get(
    '/settings/foundation',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Read the foundation's public name, address, phone and email",
        response: {
          200: foundationSettingsSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await readFoundationSettings(db, actor));
    },
  );

  app.patch(
    '/settings/foundation',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Change the foundation's public name, address, phone or email",
        body: updateFoundationSettingsBodySchema,
        response: {
          200: foundationSettingsSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const settings = await updateFoundationSettingsAs(
        db,
        actor,
        request.body,
        { ip: request.ip },
        siteRevalidator,
      );
      return reply.code(200).send(settings);
    },
  );

  return Promise.resolve();
};

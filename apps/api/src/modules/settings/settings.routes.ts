import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import {
  attendanceSettingsSchema,
  updateAttendanceSettingsBodySchema,
} from './settings.schemas.js';
import { readAttendanceSettings, updateAttendanceSettingsAs } from './settings.service.js';

export interface SettingsRoutesOptions {
  db: Db;
}

const tags = ['settings'];

/**
 * Foundation settings (M6-D23). Every route needs a session; the service checks `can()`: management
 * and admin only, 403 to anyone else. Non-GET requests also pass the Origin check.
 */
export const settingsRoutes: FastifyPluginAsyncZod<SettingsRoutesOptions> = (app, { db }) => {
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
      const settings = await updateAttendanceSettingsAs(db, actor, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(settings);
    },
  );

  return Promise.resolve();
};

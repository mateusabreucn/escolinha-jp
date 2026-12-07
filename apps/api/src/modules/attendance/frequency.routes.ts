import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { athleteIdParamsSchema } from '../athletes/athletes.schemas.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import {
  athleteAttendanceMonthSchema,
  athleteMonthQuerySchema,
  attendanceReportCsvSchema,
  attendanceReportSchema,
  reportQuerySchema,
} from './frequency.schemas.js';
import { athleteMonth, attendanceReport, attendanceReportCsv } from './frequency.service.js';

export interface FrequencyRoutesOptions {
  db: Db;
  now: () => Date;
}

const tags = ['attendance'];

/**
 * Frequency reads (M6-D17 to D20, D25; M6 spec §5): one athlete's month and the monthly report
 * with its CSV. Every route needs a session; the service checks `can()`. Attendance of minors is
 * personal data: no response is kept by a browser or proxy cache.
 */
export const frequencyRoutes: FastifyPluginAsyncZod<FrequencyRoutesOptions> = (
  app,
  { db, now },
) => {
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/athletes/:id/attendance',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Read an athlete's month of attendance: summary, days and sessions",
        params: athleteIdParamsSchema,
        querystring: athleteMonthQuerySchema,
        // 404 athlete_not_found, also to anyone who may not read the athlete's attendance.
        response: {
          200: athleteAttendanceMonthSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { params, query } = request;
      const month = await athleteMonth(db, actor, params.id, query.month, now());
      return reply.code(200).send(month);
    },
  );

  const reportErrors = {
    400: errorResponseSchema,
    401: errorResponseSchema,
    403: errorResponseSchema,
  };

  app.get(
    '/attendance/report',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Read the monthly attendance report, optionally for one group',
        querystring: reportQuerySchema,
        // 403 to anyone who does not open the report (family). A coach gets their athletes only.
        response: { 200: attendanceReportSchema, ...reportErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { month, groupId } = request.query;
      return reply.code(200).send(await attendanceReport(db, actor, month, groupId, now()));
    },
  );

  app.get(
    '/attendance/report.csv',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Download the monthly attendance report as CSV',
        querystring: reportQuerySchema,
        produces: ['text/csv'],
        response: { 200: attendanceReportCsvSchema, ...reportErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { month, groupId } = request.query;
      const { filename, content } = await attendanceReportCsv(db, actor, month, groupId, now());
      return reply
        .code(200)
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="${filename}"`)
        .send(content);
    },
  );

  return Promise.resolve();
};

import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import {
  attendanceMonthSchema,
  monthParamsSchema,
  monthReopenBodySchema,
} from './months.schemas.js';
import { closeMonth, readMonth, reopenMonth, type MonthsDeps } from './months.service.js';

export interface MonthsRoutesOptions {
  db: Db;
  now: () => Date;
}

const tags = ['attendance'];
const noContent = z.undefined().describe('No content');

const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
};

/**
 * Attendance months (M6-D11, D12; M6 spec §5): the status with its reopenings and their changes,
 * reopen and "Fechar mês". Every route needs a session; the service checks `can()`. The change
 * list names athletes: no response is kept by a browser or proxy cache.
 */
export const monthsRoutes: FastifyPluginAsyncZod<MonthsRoutesOptions> = (app, { db, now }) => {
  const deps: MonthsDeps = { db, now };

  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/attendance/months/:month',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Read the status of an attendance month, its reopenings and their changes',
        params: monthParamsSchema,
        // 403 to anyone who does not open the report (family).
        response: { 200: attendanceMonthSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await readMonth(deps, actor, request.params.month));
    },
  );

  app.post(
    '/attendance/months/:month/reopen',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Reopen a closed attendance month for 7 days, with a reason',
        params: monthParamsSchema,
        body: monthReopenBodySchema,
        // 409: attendance_month_open, attendance_month_already_reopened.
        response: { 201: attendanceMonthSchema, ...errors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const month = await reopenMonth(deps, actor, request.params.month, request.body.reason, {
        ip: request.ip,
      });
      return reply.code(201).send(month);
    },
  );

  app.post(
    '/attendance/months/:month/close',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Close the active reopening of an attendance month',
        params: monthParamsSchema,
        // 409 attendance_month_not_reopened.
        response: { 204: noContent, ...errors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await closeMonth(deps, actor, request.params.month, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  return Promise.resolve();
};

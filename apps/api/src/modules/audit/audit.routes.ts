import { can, type Action } from '@escolinha/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema, forbidden } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { exportAuditLogs, listAuditLogs } from './audit.report.js';
import { auditFilterQuerySchema, auditListQuerySchema, auditListSchema } from './audit.schemas.js';

export interface AuditRoutesOptions {
  db: Db;
}

/**
 * `onRequest` guard: runs before the query is validated, so a non-admin always gets 403 and never
 * learns anything from a 400. The services check again.
 */
function requirePermission(action: Action) {
  return (request: FastifyRequest): Promise<void> => {
    const { actor } = sessionOf(request);
    return can(actor, action) ? Promise.resolve() : Promise.reject(forbidden());
  };
}

/** Today in Brasília, `YYYY-MM-DD`, for the download's file name. */
function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

/**
 * The audit report, admin only (M3-D10). Both routes need a session and the `audit-logs` policy.
 * Responses are never cached: they list people's names and changes.
 */
export const auditRoutes: FastifyPluginAsyncZod<AuditRoutesOptions> = (app, { db }) => {
  app.addHook('onSend', (_request, reply, payload, done) => {
    reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/audit-logs',
    {
      onRequest: [requireSession, requirePermission('audit-logs.read')],
      schema: {
        tags: ['audit'],
        summary: 'List audit entries, newest first, with filters and a cursor',
        querystring: auditListQuerySchema,
        response: {
          200: auditListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listAuditLogs(db, actor, request.query));
    },
  );

  app.get(
    '/audit-logs/export',
    {
      onRequest: [requireSession, requirePermission('audit-logs.export')],
      schema: {
        tags: ['audit'],
        summary: 'Download the filtered audit report as CSV (UTF-8 with BOM, ";" separated)',
        querystring: auditFilterQuerySchema,
        response: {
          200: z.string().describe('text/csv body'),
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const csv = exportAuditLogs(db, actor, request.query);
      return (
        reply
          .code(200)
          .header('content-type', 'text/csv; charset=utf-8')
          .header('content-disposition', `attachment; filename="auditoria-${today()}.csv"`)
          // A stream is sent as is; the string schema above only documents the body.
          .send(csv as unknown as string)
      );
    },
  );

  return Promise.resolve();
};

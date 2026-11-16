import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'error']),
  db: z.enum(['ok', 'error']),
  version: z.string(),
  commit: z.string(),
});

const DB_PROBE_TIMEOUT_MS = 2000;

async function databaseIsReachable(db: Db): Promise<boolean> {
  const timeout = new Promise<never>((_resolve, reject) =>
    setTimeout(() => reject(new Error('database probe timed out')), DB_PROBE_TIMEOUT_MS).unref(),
  );
  try {
    await Promise.race([db.execute(sql`select 1`), timeout]);
    return true;
  } catch {
    return false;
  }
}

export const healthRoutes: FastifyPluginAsyncZod<{ db: Db; version: string; commit: string }> = (
  app,
  options,
) => {
  app.get(
    '/health',
    {
      schema: {
        tags: ['system'],
        summary: 'Liveness and database check',
        response: { 200: healthResponseSchema, 503: healthResponseSchema },
      },
    },
    async (_request, reply) => {
      const up = await databaseIsReachable(options.db);
      const body = {
        status: up ? 'ok' : 'error',
        db: up ? 'ok' : 'error',
        version: options.version,
        commit: options.commit,
      } as const;
      return reply.code(up ? 200 : 503).send(body);
    },
  );
  return Promise.resolve();
};

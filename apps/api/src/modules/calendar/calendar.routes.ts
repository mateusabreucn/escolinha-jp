import rateLimit from '@fastify/rate-limit';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppConfig } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { errorResponseSchema, rateLimited } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import {
  createdCalendarFeedSchema,
  feedBodySchema,
  feedQuerySchema,
  noContentSchema,
  ownCalendarFeedSchema,
} from './calendar.schemas.js';
import { createOwnFeed, getOwnFeed, readFeed, revokeOwnFeed } from './calendar.service.js';

export interface CalendarRoutesOptions {
  db: Db;
  config: Pick<AppConfig, 'appUrl'>;
  now: () => Date;
}

// M7-D13: 60 requests a minute per IP.
const FEED_PER_IP = { max: 60, timeWindow: 60_000 };
const tags = ['calendar'];

/** The caller's own link is never stored by a cache: the POST answer holds the secret. */
const noStore = (reply: FastifyReply) => reply.header('cache-control', 'no-store');

export const calendarRoutes: FastifyPluginAsyncZod<CalendarRoutesOptions> = async (
  app,
  { db, config, now },
) => {
  await app.register(rateLimit, { global: false, errorResponseBuilder: () => rateLimited() });
  const deps = { db, appUrl: config.appUrl, now };

  app.get(
    '/me/calendar-feed',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Whether the caller has a calendar link',
        response: {
          200: ownCalendarFeedSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return noStore(reply)
        .code(200)
        .send(await getOwnFeed(deps, actor));
    },
  );

  app.post(
    '/me/calendar-feed',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Create or replace the calendar link of the caller',
        response: {
          201: createdCalendarFeedSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return noStore(reply)
        .code(201)
        .send(await createOwnFeed(deps, actor, request.ip));
    },
  );

  app.delete(
    '/me/calendar-feed',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Disable the calendar link of the caller',
        response: { 204: noContentSchema, 401: errorResponseSchema, 403: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await revokeOwnFeed(deps, actor, request.ip);
      return reply.code(204).send();
    },
  );

  // Public: calendar services have no session. The token stays in the query string because the
  // request log drops it (app.ts). No HEAD twin, which would have its own rate limit count.
  app.get(
    '/calendar/feed.ics',
    {
      exposeHeadRoute: false,
      config: { rateLimit: FEED_PER_IP },
      schema: {
        tags,
        summary: 'ICS feed of open events, read with a secret link',
        querystring: feedQuerySchema,
        produces: ['text/calendar'],
        response: { 200: feedBodySchema, 404: errorResponseSchema, 429: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const calendar = await readFeed(deps, request.query.token);
      return reply
        .code(200)
        .header('content-type', 'text/calendar; charset=utf-8')
        .header('cache-control', 'private, max-age=900')
        .header('x-robots-tag', 'noindex')
        .send(calendar);
    },
  );
};

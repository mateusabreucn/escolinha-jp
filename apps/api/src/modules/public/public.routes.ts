import rateLimit from '@fastify/rate-limit';
import type { FastifyReply } from 'fastify';
import { type FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema, rateLimited } from '../../http/errors.js';
import {
  publicPostParamsSchema,
  publicPostSchema,
  publicPostsPageSchema,
  publicPostsQuerySchema,
  publicSiteSchema,
  publicSitemapSchema,
} from './public.schemas.js';
import {
  getPublicPost,
  getPublicSite,
  getPublicSitemap,
  listPublicPostsPage,
  type PublicDeps,
} from './public.service.js';

export interface PublicRoutesOptions {
  db: Db;
  now: () => Date;
}

const tags = ['public'];

/**
 * M9 spec §5: 300 requests a minute per address, one count shared by every public route (the
 * site's own server is the main caller and caches the answers).
 */
export const PUBLIC_RATE_LIMIT = { max: 300, timeWindow: 60_000 };

/** The JSON answers may be kept by any cache for a minute (M9-D11). */
const cacheable = (reply: FastifyReply) => reply.header('cache-control', 'public, max-age=60');

const limited = { 429: errorResponseSchema };

/**
 * The public, session-free read side of the site (M9 spec §5, M9-D11). Read only: GET routes and
 * nothing else. No session is read here (the auth plugin skips `/api/public/*`), so no cookie is
 * ever set. It never serves a private file or a row that is not public; anything else is 404.
 */
export const publicRoutes: FastifyPluginAsyncZod<PublicRoutesOptions> = async (
  app,
  { db, now },
) => {
  // Not global for the app: registered in this plugin's scope, it limits only the routes below,
  // and with no per-route setting they all share one count per address. No HEAD twins, which
  // would answer outside the allowlisted GET routes.
  await app.register(rateLimit, {
    ...PUBLIC_RATE_LIMIT,
    errorResponseBuilder: () => rateLimited(),
  });
  const deps: PublicDeps = { db, now };

  app.get(
    '/public/site',
    {
      exposeHeadRoute: false,
      schema: {
        tags,
        summary: 'Everything the home of the public site shows, in one answer',
        response: { 200: publicSiteSchema, ...limited },
      },
    },
    async (_request, reply) =>
      cacheable(reply)
        .code(200)
        .send(await getPublicSite(deps)),
  );

  app.get(
    '/public/posts',
    {
      exposeHeadRoute: false,
      schema: {
        tags,
        summary: 'Public posts, newest first, 12 per page',
        querystring: publicPostsQuerySchema,
        response: { 200: publicPostsPageSchema, 400: errorResponseSchema, ...limited },
      },
    },
    async (request, reply) =>
      cacheable(reply)
        .code(200)
        .send(await listPublicPostsPage(deps, request.query.cursor)),
  );

  app.get(
    '/public/posts/:id',
    {
      exposeHeadRoute: false,
      schema: {
        tags,
        summary: 'One public post (404 for anything that is not public)',
        params: publicPostParamsSchema,
        response: { 200: publicPostSchema, 404: errorResponseSchema, ...limited },
      },
    },
    async (request, reply) =>
      cacheable(reply)
        .code(200)
        .send(await getPublicPost(deps, request.params.id)),
  );

  app.get(
    '/public/sitemap',
    {
      exposeHeadRoute: false,
      schema: {
        tags,
        summary: 'The public posts and their last change, for the sitemap',
        response: { 200: publicSitemapSchema, ...limited },
      },
    },
    async (_request, reply) =>
      cacheable(reply)
        .code(200)
        .send(await getPublicSitemap(deps)),
  );

  app.get(
    '/public/media/:id',
    {
      exposeHeadRoute: false,
      schema: {
        tags,
        summary:
          'Stream a public site image (cacheable for a year; 404 for anything that is not a public site image)',
        // Any text: an id that is not a uuid answers 404 like an unknown one.
        params: z.object({ id: z.string().max(64) }),
        produces: ['image/jpeg', 'image/png', 'image/webp'],
        response: {
          200: z.file().describe('The re-encoded public image, served inline'),
          404: errorResponseSchema,
          ...limited,
        },
      },
    },
    async (request, reply) => app.files.sendPublicImage(reply, request.params.id),
  );
};

import { type FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorResponseSchema } from '../../http/errors.js';

const tags = ['public'];

/**
 * The public, session-free read side of the site (M9 spec §5). This module holds the media route;
 * the site, posts and sitemap reads join it in M9-4. It never serves a private file.
 */
export const publicRoutes: FastifyPluginAsyncZod = (app) => {
  app.get(
    '/public/media/:id',
    {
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
        },
      },
    },
    async (request, reply) => app.files.sendPublicImage(reply, request.params.id),
  );

  return Promise.resolve();
};

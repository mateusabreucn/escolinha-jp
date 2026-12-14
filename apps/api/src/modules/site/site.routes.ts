import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import { uploadSiteImage, type SiteImagesDeps } from './site.images.service.js';
import { MAX_CONCURRENT_SITE_IMAGE_UPLOADS, readSiteImage } from './site.images.upload.js';
import { siteImageResponseSchema, uploadSiteImageBodySchema } from './site.schemas.js';
import type { Db } from '../../db/client.js';

export interface SiteRoutesOptions {
  db: Db;
}

const tags = ['site'];

/**
 * Public site management (M9 spec §5, M9-D13). Every route needs a session and `site.manage`
 * (management and admin); anyone else gets 403. This module holds the image upload; the settings,
 * races and partners join it in the next issues.
 */
export const siteRoutes: FastifyPluginAsyncZod<SiteRoutesOptions> = (app, { db }) => {
  const imageDeps: SiteImagesDeps = {
    db,
    files: app.files,
    imageSlots: new SubmissionSlots(MAX_CONCURRENT_SITE_IMAGE_UPLOADS),
  };

  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.post(
    '/site/images',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary:
          'Upload an image for the public site (JPEG, PNG or WEBP, up to 5 MB); it is re-encoded without metadata',
        consumes: ['multipart/form-data'],
        body: uploadSiteImageBodySchema,
        // 400: file_type_not_allowed, image_too_small, invalid_image, validation_failed.
        // 413: file_too_large. 429: rate_limited (every upload slot is taken).
        response: {
          201: siteImageResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          413: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
      // The handler reads the multipart parts itself, after the permission check; the body schema
      // only documents them.
      validatorCompiler: () => (data: unknown) => ({ value: data }),
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const created = await uploadSiteImage(imageDeps, actor, () => readSiteImage(request));
      return reply.code(201).send(created);
    },
  );

  return Promise.resolve();
};

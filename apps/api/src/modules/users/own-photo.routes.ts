import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import type { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import { photoContentSchema, putPhotoBodySchema } from './own-photo.schemas.js';
import {
  ownPhotoFileId,
  putOwnPhoto,
  removeOwnPhoto,
  type PhotoDeps,
} from './own-photo.service.js';
import { readPhoto } from './own-photo.upload.js';

export interface OwnPhotoRoutesOptions {
  db: Db;
  /** The same counter the athlete photo route takes its slots from. */
  photoSlots: SubmissionSlots;
}

const tags = ['users'];
const noContentSchema = z.undefined().describe('No content');

/**
 * The photo of the signed-in person (DEV-356), whatever their roles. No route here takes an id:
 * each one acts on `actor.personId`. For an athlete with a login it is the photo of their profile
 * (`/athletes/:id/photo`), because both are `people.photo_file_id`.
 */
export const ownPhotoRoutes: FastifyPluginAsyncZod<OwnPhotoRoutesOptions> = (
  app,
  { db, photoSlots },
) => {
  const deps: PhotoDeps = { db, files: app.files, photoSlots };

  // The photo keeps the `private, no-store` that sendFile sets; every other answer is not stored.
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/me/photo',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Download the caller's own photo",
        produces: ['image/jpeg', 'image/png', 'image/webp'],
        // 404 code: photo_not_found.
        response: {
          200: photoContentSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return app.files.sendFile(reply, await ownPhotoFileId(deps, actor));
    },
  );

  app.put(
    '/me/photo',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Set the caller's own photo (the previous file is kept)",
        consumes: ['multipart/form-data'],
        body: putPhotoBodySchema,
        // 400 codes: invalid_photo, file_too_large, file_type_not_allowed. 429: every upload slot
        // is taken (MAX_CONCURRENT_PHOTO_UPLOADS).
        response: {
          204: noContentSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
      // The handler reads the one file part itself, after the permission check; the body schema
      // only documents it.
      validatorCompiler: () => (data: unknown) => ({ value: data }),
    },
    async (request, reply) => {
      const { actor, reloadActor } = sessionOf(request);
      await putOwnPhoto(deps, actor, () => readPhoto(request), reloadActor, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  app.delete(
    '/me/photo',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Remove the caller's own photo (the file is kept)",
        response: { 204: noContentSchema, 401: errorResponseSchema, 403: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await removeOwnPhoto(deps, actor, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  return Promise.resolve();
};

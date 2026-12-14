import {
  copyRaceYearSchema,
  sitePartnerCreateSchema,
  sitePartnerMoveSchema,
  sitePartnerUpdateSchema,
  siteRaceCreateSchema,
  siteRaceUpdateSchema,
  siteSettingsUpdateSchema,
} from '@escolinha/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import { uploadSiteImage, type SiteImagesDeps } from './site.images.service.js';
import { MAX_CONCURRENT_SITE_IMAGE_UPLOADS, readSiteImage } from './site.images.upload.js';
import {
  createSitePartner,
  deleteSitePartner,
  listSitePartners,
  moveSitePartner,
  updateSitePartner,
} from './site.partners.service.js';
import {
  copySiteRaceYear,
  createSiteRace,
  deleteSiteRace,
  listSiteRaces,
  updateSiteRace,
} from './site.races.service.js';
import {
  siteIdParamsSchema,
  siteImageResponseSchema,
  sitePartnerSchema,
  sitePartnersListSchema,
  siteRaceSchema,
  siteRacesCopiedSchema,
  siteRacesListSchema,
  siteRacesQuerySchema,
  siteSettingsSchema,
  uploadSiteImageBodySchema,
} from './site.schemas.js';
import { getSiteSettings, updateSiteSettings } from './site.settings.service.js';
import { NOOP_SITE_REVALIDATOR, type SiteRevalidator } from './revalidate.js';
import type { SiteDeps } from './site.support.js';
import type { Db } from '../../db/client.js';

export interface SiteRoutesOptions {
  db: Db;
  /** The clock for a race's status and the default circuit year; tests pass a fixed one. */
  now?: () => Date;
  siteRevalidator?: SiteRevalidator;
}

const tags = ['site'];

const commonErrors = {
  401: errorResponseSchema,
  403: errorResponseSchema,
};

/**
 * Public site management (M9 spec §5, M9-D13). Every route needs a session and `site.manage`
 * (management and admin); anyone else gets 403. The image upload (M9-2), the settings, the races
 * and the partners (M9-3). The service of each route checks `site.manage` first.
 */
export const siteRoutes: FastifyPluginAsyncZod<SiteRoutesOptions> = (
  app,
  { db, now = () => new Date(), siteRevalidator = NOOP_SITE_REVALIDATOR },
) => {
  const deps: SiteDeps = { db, files: app.files, now, log: app.log, siteRevalidator };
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

  // ---- settings (M9-D4, D5) -----------------------------------------------------------------

  app.get(
    '/site/settings',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Read the site texts, photos and section switches',
        response: { 200: siteSettingsSchema, ...commonErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getSiteSettings(deps, actor));
    },
  );

  app.patch(
    '/site/settings',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Edit the site texts, photos, links and section switches',
        body: siteSettingsUpdateSchema,
        // 400: invalid_url, text_too_long, too_many_numbers, invalid_image, validation_failed.
        response: { 200: siteSettingsSchema, 400: errorResponseSchema, ...commonErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const saved = await updateSiteSettings(deps, actor, request.body, { ip: request.ip });
      return reply.code(200).send(saved);
    },
  );

  // ---- races (M9-D2) -------------------------------------------------------------------------

  app.get(
    '/site/races',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List the races of a circuit year (the active year by default)',
        querystring: siteRacesQuerySchema,
        response: { 200: siteRacesListSchema, 400: errorResponseSchema, ...commonErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listSiteRaces(deps, actor, request.query.year));
    },
  );

  app.post(
    '/site/races',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Create a race',
        body: siteRaceCreateSchema,
        // 400: invalid_url, text_too_long, invalid_image, validation_failed.
        response: { 201: siteRaceSchema, 400: errorResponseSchema, ...commonErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const race = await createSiteRace(deps, actor, request.body, { ip: request.ip });
      return reply.code(201).send(race);
    },
  );

  // Registered before `/site/races/:id` so the fixed path is never read as an id.
  app.post(
    '/site/races/copy-year',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Copy the races of a year into an empty year, each with a banner of its own',
        body: copyRaceYearSchema,
        // 404: year_empty. 409: year_not_empty.
        response: {
          201: siteRacesCopiedSchema,
          400: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
          ...commonErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const items = await copySiteRaceYear(deps, actor, request.body, { ip: request.ip });
      return reply.code(201).send({ items });
    },
  );

  app.patch(
    '/site/races/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Edit a race',
        params: siteIdParamsSchema,
        body: siteRaceUpdateSchema,
        response: {
          200: siteRaceSchema,
          400: errorResponseSchema,
          404: errorResponseSchema,
          ...commonErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const race = await updateSiteRace(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(race);
    },
  );

  app.delete(
    '/site/races/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Delete a race and its banner',
        params: siteIdParamsSchema,
        response: {
          204: z.undefined().describe('No content'),
          400: errorResponseSchema,
          404: errorResponseSchema,
          ...commonErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await deleteSiteRace(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  // ---- partners (M9-D3) ----------------------------------------------------------------------

  app.get(
    '/site/partners',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List the partners by kind and position',
        response: { 200: sitePartnersListSchema, ...commonErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listSitePartners(deps, actor));
    },
  );

  app.post(
    '/site/partners',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Create a partner at the end of its kind',
        body: sitePartnerCreateSchema,
        // 400: invalid_url, text_too_long, invalid_image, validation_failed.
        response: { 201: sitePartnerSchema, 400: errorResponseSchema, ...commonErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const partner = await createSitePartner(deps, actor, request.body, { ip: request.ip });
      return reply.code(201).send(partner);
    },
  );

  app.patch(
    '/site/partners/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Edit a partner, including its active switch',
        params: siteIdParamsSchema,
        body: sitePartnerUpdateSchema,
        response: {
          200: sitePartnerSchema,
          400: errorResponseSchema,
          404: errorResponseSchema,
          ...commonErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const partner = await updateSitePartner(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(partner);
    },
  );

  app.delete(
    '/site/partners/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Delete a partner',
        params: siteIdParamsSchema,
        response: {
          204: z.undefined().describe('No content'),
          400: errorResponseSchema,
          404: errorResponseSchema,
          ...commonErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await deleteSitePartner(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  app.post(
    '/site/partners/:id/move',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Move a partner up or down inside its kind',
        params: siteIdParamsSchema,
        body: sitePartnerMoveSchema,
        response: {
          200: sitePartnersListSchema,
          400: errorResponseSchema,
          404: errorResponseSchema,
          ...commonErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const items = await moveSitePartner(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(items);
    },
  );

  return Promise.resolve();
};

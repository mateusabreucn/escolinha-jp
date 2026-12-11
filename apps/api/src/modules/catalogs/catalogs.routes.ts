import type { FastifyInstance } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import {
  catalogIdParamsSchema,
  catalogListQuerySchema,
  categorySchema,
  confirmationRequiredSchema,
  createCategoryBodySchema,
  deactivateCategoryBodySchema,
  createDisciplineBodySchema,
  createDocumentTypeBodySchema,
  createInventoryCategoryBodySchema,
  createLocationBodySchema,
  createModalityBodySchema,
  createTechnicalLevelBodySchema,
  disciplineSchema,
  documentTypeSchema,
  inventoryCategorySchema,
  locationSchema,
  modalitySchema,
  programmeQuerySchema,
  technicalLevelSchema,
  updateCategoryBodySchema,
  updateDisciplineBodySchema,
  updateDocumentTypeBodySchema,
  updateInventoryCategoryBodySchema,
  updateLocationBodySchema,
  updateModalityBodySchema,
  updateTechnicalLevelBodySchema,
} from './catalogs.schemas.js';
import {
  categoriesService,
  disciplinesService,
  documentTypesService,
  inventoryCategoriesService,
  listProgramme,
  locationsService,
  modalitiesService,
  technicalLevelsService,
  type CatalogService,
} from './catalogs.service.js';

export interface CatalogsRoutesOptions {
  db: Db;
}

interface CatalogRoutes<Item extends z.ZodType, Create extends z.ZodType, Patch extends z.ZodType> {
  /** The URL segment after `/catalogs/`. */
  path: string;
  /** English singular, for the OpenAPI summaries. */
  label: string;
  item: Item;
  create: Create;
  patch: Patch;
  service: CatalogService<z.output<Item>, z.output<Create>, z.output<Patch>>;
  /** What POST answers with 409, when it can (e.g. duplicate inventory category name). */
  createConflict?: z.ZodType;
  /** What only PATCH answers with 409 (disciplines with marks, duplicate inventory category name). */
  updateConflict?: z.ZodType;
  /** What PATCH and deactivate answer with 409, when they can (only categories). */
  patchConflict?: z.ZodType;
  /** The optional body of deactivate (only categories: `confirm`). */
  deactivate?: z.ZodType;
}

const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

/** The five routes of one catalog. Every route needs a session; the service checks `can()`. */
function registerCatalog<Item extends z.ZodType, Create extends z.ZodType, Patch extends z.ZodType>(
  app: FastifyInstance,
  db: Db,
  def: CatalogRoutes<Item, Create, Patch>,
): void {
  const { path, label, item, service } = def;
  // The route schemas are generic here, so Fastify cannot infer request types from them. The
  // validator compiler has already checked each input, and the casts below only name its type.
  type Params = z.output<typeof catalogIdParamsSchema>;
  type Query = z.output<typeof catalogListQuerySchema>;
  const base = `/catalogs/${path}`;
  const tags = ['catalogs'];

  app.get(
    base,
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: `List ${label} rows`,
        querystring: catalogListQuerySchema,
        response: {
          200: z.array(item),
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const rows = await service.list(
        db,
        actor,
        (request.query as Query).includeInactive === 'true',
      );
      return reply.code(200).send(rows);
    },
  );

  app.post(
    base,
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: `Create a ${label}`,
        body: def.create,
        response: {
          201: item,
          400: errors[400],
          401: errors[401],
          403: errors[403],
          ...(def.createConflict ? { 409: def.createConflict } : {}),
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const row = await service.create(db, actor, request.body as z.output<Create>, {
        ip: request.ip,
      });
      return reply.code(201).send(row);
    },
  );

  app.patch(
    `${base}/:id`,
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: `Edit a ${label}`,
        params: catalogIdParamsSchema,
        body: def.patch,
        response: {
          200: item,
          ...errors,
          ...(def.patchConflict ? { 409: def.patchConflict } : {}),
          ...(def.updateConflict ? { 409: def.updateConflict } : {}),
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const row = await service.update(
        db,
        actor,
        (request.params as Params).id,
        request.body as z.output<Patch>,
        { ip: request.ip },
      );
      return reply.code(200).send(row);
    },
  );

  app.post(
    `${base}/:id/deactivate`,
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: `Deactivate a ${label}`,
        params: catalogIdParamsSchema,
        ...(def.deactivate ? { body: def.deactivate } : {}),
        response: {
          200: item,
          ...errors,
          ...(def.patchConflict ? { 409: def.patchConflict } : {}),
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const body = request.body as { confirm?: boolean } | undefined;
      const row = await service.deactivate(
        db,
        actor,
        (request.params as Params).id,
        { ip: request.ip },
        body?.confirm === true,
      );
      return reply.code(200).send(row);
    },
  );

  app.post(
    `${base}/:id/reactivate`,
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: `Reactivate a ${label}`,
        params: catalogIdParamsSchema,
        response: { 200: item, ...errors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const row = await service.reactivate(db, actor, (request.params as Params).id, {
        ip: request.ip,
      });
      return reply.code(200).send(row);
    },
  );
}

/**
 * The six catalogs management edits without code (M4 spec §5): categories, technical levels,
 * modalities, disciplines, document types and locations. Any session lists; only management and
 * admin write. Nothing is ever deleted, rows are deactivated.
 */
export const catalogsRoutes: FastifyPluginAsyncZod<CatalogsRoutesOptions> = (app, { db }) => {
  // The catalogs change under the panel's feet: never served from a cache.
  app.addHook('onSend', (_request, reply, payload, done) => {
    reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  registerCatalog(app, db, {
    path: 'categories',
    label: 'category',
    item: categorySchema,
    create: createCategoryBodySchema,
    patch: updateCategoryBodySchema,
    service: categoriesService,
    patchConflict: confirmationRequiredSchema,
    deactivate: deactivateCategoryBodySchema,
  });
  registerCatalog(app, db, {
    path: 'technical-levels',
    label: 'technical level',
    item: technicalLevelSchema,
    create: createTechnicalLevelBodySchema,
    patch: updateTechnicalLevelBodySchema,
    service: technicalLevelsService,
  });
  registerCatalog(app, db, {
    path: 'modalities',
    label: 'modality',
    item: modalitySchema,
    create: createModalityBodySchema,
    patch: updateModalityBodySchema,
    service: modalitiesService,
  });
  registerCatalog(app, db, {
    path: 'disciplines',
    label: 'discipline',
    item: disciplineSchema,
    create: createDisciplineBodySchema,
    patch: updateDisciplineBodySchema,
    service: disciplinesService,
    updateConflict: errorResponseSchema,
  });
  app.get(
    '/catalogs/disciplines/programme',
    {
      onRequest: requireSession,
      schema: {
        tags: ['catalogs'],
        summary: 'List the CBAt programme of a category and sex',
        querystring: programmeQuerySchema,
        response: {
          200: z.array(disciplineSchema),
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listProgramme(db, actor, request.query));
    },
  );
  registerCatalog(app, db, {
    path: 'document-types',
    label: 'document type',
    item: documentTypeSchema,
    create: createDocumentTypeBodySchema,
    patch: updateDocumentTypeBodySchema,
    service: documentTypesService,
  });
  registerCatalog(app, db, {
    path: 'locations',
    label: 'location',
    item: locationSchema,
    create: createLocationBodySchema,
    patch: updateLocationBodySchema,
    service: locationsService,
  });
  registerCatalog(app, db, {
    path: 'inventory-categories',
    label: 'inventory category',
    item: inventoryCategorySchema,
    create: createInventoryCategoryBodySchema,
    patch: updateInventoryCategoryBodySchema,
    service: inventoryCategoriesService,
    createConflict: errorResponseSchema,
    updateConflict: errorResponseSchema,
  });

  return Promise.resolve();
};

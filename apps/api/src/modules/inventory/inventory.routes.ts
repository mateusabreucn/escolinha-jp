import {
  createLoanCreateBodySchema,
  inventoryItemCreateSchema,
  inventoryItemUpdateSchema,
  inventoryVariantCreateSchema,
  inventoryVariantUpdateSchema,
  loanLostBodySchema,
  loanReturnBodySchema,
  stockMovementBodySchema,
} from '@escolinha/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import {
  inventoryIdParamsSchema,
  inventoryItemSchema,
  inventoryItemsListQuerySchema,
  inventoryItemsListSchema,
  inventorySummarySchema,
  inventoryVariantSchema,
  loanSchema,
  loansListQuerySchema,
  loansListResponseSchema,
  lowStockListResponseSchema,
  stockMovementSchema,
  stockMovementsListQuerySchema,
  stockMovementsListResponseSchema,
} from './inventory.schemas.js';
import {
  createInventoryItem,
  createInventoryVariant,
  deleteInventoryItem,
  deleteInventoryVariant,
  getInventoryItem,
  listInventoryItems,
  setInventoryItemActive,
  setInventoryVariantActive,
  updateInventoryItem,
  updateInventoryVariant,
} from './inventory.service.js';
import { createLoan, listLoans, markLoanLost, returnLoan } from './loans.service.js';
import { getInventorySummary, listLowStock } from './low-stock.service.js';
import { createStockMovement, listStockMovements } from './movements.service.js';

export interface InventoryRoutesOptions {
  db: Db;
  /** The clock for loan dates and timestamps; tests pass a fixed one. */
  now?: () => Date;
}

const commonErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
};

/**
 * Inventory catalog, stock movements and uniform loans routes (M8 spec §5). Management and admin
 * only; coaches, athletes and guardians get 403.
 */
export const inventoryRoutes: FastifyPluginAsyncZod<InventoryRoutesOptions> = (
  app,
  { db, now = () => new Date() },
) => {
  const loanCreateSchema = createLoanCreateBodySchema(now);
  app.addHook('onSend', (_request, reply, payload, done) => {
    reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/inventory/items',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'List inventory items with their variants',
        querystring: inventoryItemsListQuerySchema,
        response: {
          200: inventoryItemsListSchema,
          ...commonErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const items = await listInventoryItems(db, actor, request.query);
      return reply.code(200).send(items);
    },
  );

  app.post(
    '/inventory/items',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Create an inventory item with its variants',
        body: inventoryItemCreateSchema,
        response: {
          201: inventoryItemSchema,
          ...commonErrors,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const item = await createInventoryItem(db, actor, request.body, { ip: request.ip });
      return reply.code(201).send(item);
    },
  );

  app.get(
    '/inventory/items/:id',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Get an inventory item with its variants',
        params: inventoryIdParamsSchema,
        response: {
          200: inventoryItemSchema,
          ...commonErrors,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const item = await getInventoryItem(db, actor, request.params.id);
      return reply.code(200).send(item);
    },
  );

  app.patch(
    '/inventory/items/:id',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Update an inventory item',
        params: inventoryIdParamsSchema,
        body: inventoryItemUpdateSchema,
        response: {
          200: inventoryItemSchema,
          ...commonErrors,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const item = await updateInventoryItem(db, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(item);
    },
  );

  app.delete(
    '/inventory/items/:id',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Delete an inventory item with no movements',
        params: inventoryIdParamsSchema,
        response: {
          204: z.undefined().describe('No content'),
          ...commonErrors,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await deleteInventoryItem(db, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  app.post(
    '/inventory/items/:id/deactivate',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Deactivate an inventory item',
        params: inventoryIdParamsSchema,
        response: {
          200: inventoryItemSchema,
          ...commonErrors,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const item = await setInventoryItemActive(db, actor, request.params.id, false, {
        ip: request.ip,
      });
      return reply.code(200).send(item);
    },
  );

  app.post(
    '/inventory/items/:id/reactivate',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Reactivate an inventory item',
        params: inventoryIdParamsSchema,
        response: {
          200: inventoryItemSchema,
          ...commonErrors,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const item = await setInventoryItemActive(db, actor, request.params.id, true, {
        ip: request.ip,
      });
      return reply.code(200).send(item);
    },
  );

  app.post(
    '/inventory/items/:id/variants',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Add a variant to an inventory item',
        params: inventoryIdParamsSchema,
        body: inventoryVariantCreateSchema,
        response: {
          201: inventoryVariantSchema,
          ...commonErrors,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const variant = await createInventoryVariant(db, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(201).send(variant);
    },
  );

  app.patch(
    '/inventory/variants/:id',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Update an inventory variant label or minimum quantity',
        params: inventoryIdParamsSchema,
        body: inventoryVariantUpdateSchema,
        response: {
          200: inventoryVariantSchema,
          ...commonErrors,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const variant = await updateInventoryVariant(db, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(variant);
    },
  );

  app.delete(
    '/inventory/variants/:id',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Delete an inventory variant with no movements',
        params: inventoryIdParamsSchema,
        response: {
          204: z.undefined().describe('No content'),
          ...commonErrors,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await deleteInventoryVariant(db, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  app.post(
    '/inventory/variants/:id/deactivate',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Deactivate an inventory variant',
        params: inventoryIdParamsSchema,
        response: {
          200: inventoryVariantSchema,
          ...commonErrors,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const variant = await setInventoryVariantActive(db, actor, request.params.id, false, {
        ip: request.ip,
      });
      return reply.code(200).send(variant);
    },
  );

  app.post(
    '/inventory/variants/:id/reactivate',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Reactivate an inventory variant',
        params: inventoryIdParamsSchema,
        response: {
          200: inventoryVariantSchema,
          ...commonErrors,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const variant = await setInventoryVariantActive(db, actor, request.params.id, true, {
        ip: request.ip,
      });
      return reply.code(200).send(variant);
    },
  );

  app.post(
    '/inventory/variants/:id/movements',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Record a stock movement for an inventory variant',
        params: inventoryIdParamsSchema,
        body: stockMovementBodySchema,
        response: {
          201: stockMovementSchema,
          ...commonErrors,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const movement = await createStockMovement(db, actor, request.params.id, request.body);
      return reply.code(201).send(movement);
    },
  );

  app.get(
    '/inventory/movements',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'List stock movements ledger',
        querystring: stockMovementsListQuerySchema,
        response: {
          200: stockMovementsListResponseSchema,
          ...commonErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await listStockMovements(db, actor, request.query);
      return reply.code(200).send(result);
    },
  );

  app.get(
    '/inventory/low-stock',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'List low-stock inventory variants',
        response: {
          200: lowStockListResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await listLowStock(db, actor);
      return reply.code(200).send(result);
    },
  );

  app.get(
    '/inventory/summary',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Get inventory summary counts',
        response: {
          200: inventorySummarySchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await getInventorySummary(db, actor);
      return reply.code(200).send(result);
    },
  );

  app.post(
    '/loans',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Deliver a uniform loan and record its delivery movement',
        body: loanCreateSchema,
        response: {
          201: loanSchema,
          ...commonErrors,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const loan = await createLoan(db, actor, request.body, { ip: request.ip, now });
      return reply.code(201).send(loan);
    },
  );

  app.get(
    '/loans',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'List uniform loans, oldest open first',
        querystring: loansListQuerySchema,
        response: {
          200: loansListResponseSchema,
          ...commonErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await listLoans(db, actor, request.query);
      return reply.code(200).send(result);
    },
  );

  app.post(
    '/loans/:id/return',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Record a full or partial uniform loan return',
        params: inventoryIdParamsSchema,
        body: loanReturnBodySchema,
        response: {
          200: loanSchema,
          ...commonErrors,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const loan = await returnLoan(db, actor, request.params.id, request.body, {
        ip: request.ip,
        now,
      });
      return reply.code(200).send(loan);
    },
  );

  app.post(
    '/loans/:id/lost',
    {
      onRequest: requireSession,
      schema: {
        tags: ['inventory'],
        summary: 'Mark uniform loan units as lost without moving stock',
        params: inventoryIdParamsSchema,
        body: loanLostBodySchema,
        response: {
          200: loanSchema,
          ...commonErrors,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const loan = await markLoanLost(db, actor, request.params.id, request.body, {
        ip: request.ip,
        now,
      });
      return reply.code(200).send(loan);
    },
  );

  return Promise.resolve();
};

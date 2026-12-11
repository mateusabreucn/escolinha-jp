import { STOCK_MOVEMENT_KINDS, STOCK_MOVEMENT_REASONS } from '@escolinha/shared';
import { z } from 'zod';

export const inventoryIdParamsSchema = z.object({
  id: z.uuid(),
});

export const inventoryItemsListQuerySchema = z.object({
  categoryId: z.uuid().optional(),
  /** Defaults to active items only; `all` returns both active and inactive. */
  active: z.enum(['true', 'false', 'all']).default('true'),
});

export const inventoryVariantSchema = z
  .object({
    id: z.uuid(),
    itemId: z.uuid(),
    label: z.string(),
    quantity: z.number().int(),
    minQuantity: z.number().int(),
    active: z.boolean(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'InventoryVariant' });

export type InventoryVariantDto = z.output<typeof inventoryVariantSchema>;

export const inventoryItemSchema = z
  .object({
    id: z.uuid(),
    categoryId: z.uuid(),
    categoryName: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    loanable: z.boolean(),
    active: z.boolean(),
    variants: z.array(inventoryVariantSchema),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'InventoryItem' });

export type InventoryItemDto = z.output<typeof inventoryItemSchema>;

export const inventoryItemsListSchema = z.array(inventoryItemSchema);

export const stockMovementActorSchema = z
  .object({
    userId: z.uuid(),
    name: z.string(),
  })
  .meta({ id: 'StockMovementActor' });

export const stockMovementSchema = z
  .object({
    id: z.uuid(),
    variantId: z.uuid(),
    variantLabel: z.string(),
    itemId: z.uuid(),
    itemName: z.string(),
    kind: z.enum(STOCK_MOVEMENT_KINDS),
    reason: z.enum(STOCK_MOVEMENT_REASONS),
    delta: z.number().int(),
    quantityAfter: z.number().int(),
    note: z.string().nullable(),
    loanId: z.uuid().nullable(),
    createdBy: stockMovementActorSchema,
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'StockMovement' });

export type StockMovementDto = z.output<typeof stockMovementSchema>;

export const stockMovementsListQuerySchema = z.object({
  variantId: z.uuid().optional(),
  itemId: z.uuid().optional(),
  kind: z.enum(STOCK_MOVEMENT_KINDS).optional(),
  cursor: z.string().min(1).max(200).optional(),
});

export type StockMovementsListQuery = z.output<typeof stockMovementsListQuerySchema>;

export const stockMovementsListResponseSchema = z
  .object({
    items: z.array(stockMovementSchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'StockMovementsListResponse' });

export type StockMovementsListResponse = z.output<typeof stockMovementsListResponseSchema>;

export const lowStockItemSchema = z
  .object({
    itemId: z.uuid(),
    itemName: z.string(),
    categoryId: z.uuid(),
    categoryName: z.string(),
    loanable: z.boolean(),
    variantId: z.uuid(),
    variantLabel: z.string(),
    quantity: z.number().int().nonnegative(),
    minQuantity: z.number().int().positive(),
    deficit: z.number().int().positive(),
  })
  .meta({ id: 'LowStockItem' });

export type LowStockItemDto = z.output<typeof lowStockItemSchema>;

export const lowStockListResponseSchema = z
  .object({
    items: z.array(lowStockItemSchema),
    count: z.number().int().nonnegative(),
  })
  .meta({ id: 'LowStockListResponse' });

export type LowStockListResponse = z.output<typeof lowStockListResponseSchema>;

export const inventorySummarySchema = z
  .object({
    lowStockCount: z.number().int().nonnegative(),
    openLoansCount: z.number().int().nonnegative(),
  })
  .meta({ id: 'InventorySummary' });

export type InventorySummaryDto = z.output<typeof inventorySummarySchema>;

export const loanSchema = z
  .object({
    id: z.uuid(),
    athleteId: z.uuid(),
    athleteName: z.string(),
    athleteInactive: z.boolean(),
    itemId: z.uuid(),
    itemName: z.string(),
    variantId: z.uuid(),
    variantLabel: z.string(),
    quantity: z.number().int(),
    returnedQuantity: z.number().int(),
    lostQuantity: z.number().int(),
    outstandingQuantity: z.number().int(),
    note: z.string().nullable(),
    lentBy: stockMovementActorSchema,
    lentAt: z.iso.datetime(),
    closedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'UniformLoan' });

export type LoanDto = z.output<typeof loanSchema>;

export const loansListQuerySchema = z.object({
  status: z.enum(['open', 'all']).default('open'),
  athleteId: z.uuid().optional(),
  itemId: z.uuid().optional(),
  cursor: z.string().min(1).max(300).optional(),
});

export type LoansListQuery = z.output<typeof loansListQuerySchema>;

export const loansListResponseSchema = z
  .object({
    items: z.array(loanSchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'LoansListResponse' });

export type LoansListResponse = z.output<typeof loansListResponseSchema>;

/** Narrow loan projection for `GET /api/athletes/:id/loans` (M8-D20): exposes no stock levels or staff internals. */
export const athleteLoanSchema = z
  .object({
    id: z.uuid(),
    itemName: z.string(),
    variantLabel: z.string(),
    quantity: z.number().int(),
    returnedQuantity: z.number().int(),
    lostQuantity: z.number().int(),
    outstandingQuantity: z.number().int(),
    note: z.string().nullable(),
    lentAt: z.iso.datetime(),
    closedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'AthleteLoan' });

export type AthleteLoanDto = z.output<typeof athleteLoanSchema>;

export const athleteLoansListResponseSchema = z
  .object({
    items: z.array(athleteLoanSchema),
  })
  .meta({ id: 'AthleteLoansListResponse' });

export type AthleteLoansListResponse = z.output<typeof athleteLoansListResponseSchema>;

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

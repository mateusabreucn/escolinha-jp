import type { StockMovementKind, StockMovementReason } from '@escolinha/shared';
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import {
  inventoryCategories,
  inventoryItems,
  inventoryVariants,
  stockMovements,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type InventoryCategoryRow = typeof inventoryCategories.$inferSelect;
export type InventoryItemRow = typeof inventoryItems.$inferSelect;
export type InventoryVariantRow = typeof inventoryVariants.$inferSelect;
export type StockMovementRow = typeof stockMovements.$inferSelect;

export interface InventoryItemWithCategory extends InventoryItemRow {
  categoryName: string;
}

export interface InventoryItemWithVariants extends InventoryItemWithCategory {
  variants: InventoryVariantRow[];
}

export interface InsertVariantValues {
  itemId: string;
  label: string;
  minQuantity: number;
}

/** Allowed mutable columns on a variant; `quantity` is never updated directly (M8-D17). */
export interface UpdateVariantValues {
  label?: string;
  minQuantity?: number;
  active?: boolean;
}

export interface InsertStockMovementValues {
  variantId: string;
  kind: StockMovementKind;
  reason: StockMovementReason;
  delta: number;
  quantityAfter: number;
  note: string | null;
  loanId: string | null;
  createdBy: string;
}

/**
 * Atomic single-statement stock update (M8-D17). Returns the new `quantity`, or `null` if the
 * variant does not exist or applying `delta` would drop quantity below zero.
 */
export async function applyVariantQuantityDelta(
  tx: DbTransaction,
  variantId: string,
  delta: number,
): Promise<number | null> {
  const [updated] = await tx
    .update(inventoryVariants)
    .set({
      quantity: sql`${inventoryVariants.quantity} + ${delta}`,
      updatedAt: new Date(),
    })
    .where(
      and(eq(inventoryVariants.id, variantId), sql`${inventoryVariants.quantity} + ${delta} >= 0`),
    )
    .returning({ quantity: inventoryVariants.quantity });
  return updated ? updated.quantity : null;
}

export async function insertStockMovement(
  tx: DbTransaction,
  values: InsertStockMovementValues,
): Promise<StockMovementRow> {
  // Use clock_timestamp() (wall-clock after the variant row lock) rather than the transaction-start
  // default now(), so concurrent movements on the same variant stay in quantity_after order.
  const [row] = await tx
    .insert(stockMovements)
    .values({ ...values, createdAt: sql`clock_timestamp()` })
    .returning();
  if (!row) throw new Error('stock_movements insert returned nothing');
  return row;
}

export async function findCategoryById(
  db: DbExecutor,
  id: string,
): Promise<InventoryCategoryRow | undefined> {
  const [row] = await db.select().from(inventoryCategories).where(eq(inventoryCategories.id, id));
  return row;
}

export async function listItemsWithVariants(
  db: DbExecutor,
  filter: { categoryId?: string; active?: boolean },
): Promise<InventoryItemWithVariants[]> {
  const conditions: SQL[] = [];
  if (filter.categoryId !== undefined) {
    conditions.push(eq(inventoryItems.categoryId, filter.categoryId));
  }
  if (filter.active !== undefined) {
    conditions.push(eq(inventoryItems.active, filter.active));
  }

  const rows = await db
    .select({
      item: inventoryItems,
      categoryName: inventoryCategories.name,
    })
    .from(inventoryItems)
    .innerJoin(inventoryCategories, eq(inventoryCategories.id, inventoryItems.categoryId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      asc(inventoryCategories.sortOrder),
      asc(inventoryCategories.name),
      asc(inventoryItems.name),
      asc(inventoryItems.id),
    );

  if (rows.length === 0) return [];

  const itemIds = rows.map((r) => r.item.id);
  const variantRows = await db
    .select()
    .from(inventoryVariants)
    .where(inArray(inventoryVariants.itemId, itemIds))
    .orderBy(asc(inventoryVariants.label), asc(inventoryVariants.id));

  const variantsByItem = new Map<string, InventoryVariantRow[]>();
  for (const variant of variantRows) {
    const list = variantsByItem.get(variant.itemId) ?? [];
    list.push(variant);
    variantsByItem.set(variant.itemId, list);
  }

  return rows.map(({ item, categoryName }) => ({
    ...item,
    categoryName,
    variants: variantsByItem.get(item.id) ?? [],
  }));
}

export async function findItemWithVariants(
  db: DbExecutor,
  id: string,
): Promise<InventoryItemWithVariants | undefined> {
  const [row] = await db
    .select({
      item: inventoryItems,
      categoryName: inventoryCategories.name,
    })
    .from(inventoryItems)
    .innerJoin(inventoryCategories, eq(inventoryCategories.id, inventoryItems.categoryId))
    .where(eq(inventoryItems.id, id));

  if (!row) return undefined;

  const variants = await db
    .select()
    .from(inventoryVariants)
    .where(eq(inventoryVariants.itemId, id))
    .orderBy(asc(inventoryVariants.label), asc(inventoryVariants.id));

  return {
    ...row.item,
    categoryName: row.categoryName,
    variants,
  };
}

export async function lockItemRow(
  tx: DbTransaction,
  id: string,
): Promise<InventoryItemRow | undefined> {
  const [row] = await tx
    .select()
    .from(inventoryItems)
    .where(eq(inventoryItems.id, id))
    .for('update');
  return row;
}

export async function insertItem(
  tx: DbTransaction,
  values: {
    categoryId: string;
    name: string;
    description: string | null;
    loanable: boolean;
  },
): Promise<InventoryItemRow> {
  const [row] = await tx.insert(inventoryItems).values(values).returning();
  if (!row) throw new Error('inventory_items insert returned nothing');
  return row;
}

export async function updateItem(
  tx: DbTransaction,
  id: string,
  values: Partial<{
    categoryId: string;
    name: string;
    description: string | null;
    loanable: boolean;
    active: boolean;
  }>,
): Promise<InventoryItemRow> {
  const [row] = await tx
    .update(inventoryItems)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(inventoryItems.id, id))
    .returning();
  if (!row) throw new Error('inventory_items update returned nothing');
  return row;
}

export async function itemHasMovements(tx: DbTransaction, itemId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: stockMovements.id })
    .from(stockMovements)
    .innerJoin(inventoryVariants, eq(inventoryVariants.id, stockMovements.variantId))
    .where(eq(inventoryVariants.itemId, itemId))
    .limit(1);
  return row !== undefined;
}

export async function deleteItemAndVariants(tx: DbTransaction, itemId: string): Promise<void> {
  await tx.delete(inventoryVariants).where(eq(inventoryVariants.itemId, itemId));
  await tx.delete(inventoryItems).where(eq(inventoryItems.id, itemId));
}

export async function findVariantById(
  tx: DbExecutor,
  id: string,
): Promise<InventoryVariantRow | undefined> {
  const [row] = await tx.select().from(inventoryVariants).where(eq(inventoryVariants.id, id));
  return row;
}

export async function lockVariantRow(
  tx: DbTransaction,
  id: string,
): Promise<InventoryVariantRow | undefined> {
  const [row] = await tx
    .select()
    .from(inventoryVariants)
    .where(eq(inventoryVariants.id, id))
    .for('update');
  return row;
}

export async function lockItemVariants(
  tx: DbTransaction,
  itemId: string,
): Promise<InventoryVariantRow[]> {
  return tx
    .select()
    .from(inventoryVariants)
    .where(eq(inventoryVariants.itemId, itemId))
    .orderBy(asc(inventoryVariants.id))
    .for('update');
}

export async function countItemVariants(tx: DbTransaction, itemId: string): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(inventoryVariants)
    .where(eq(inventoryVariants.itemId, itemId));
  return row?.n ?? 0;
}

export async function variantHasMovements(tx: DbTransaction, variantId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: stockMovements.id })
    .from(stockMovements)
    .where(eq(stockMovements.variantId, variantId))
    .limit(1);
  return row !== undefined;
}

/** Inserts a new variant with `quantity = 0`; opening stock must go through `recordMovement`. */
export async function insertVariant(
  tx: DbTransaction,
  values: InsertVariantValues,
): Promise<InventoryVariantRow> {
  const [row] = await tx
    .insert(inventoryVariants)
    .values({
      itemId: values.itemId,
      label: values.label,
      quantity: 0,
      minQuantity: values.minQuantity,
    })
    .returning();
  if (!row) throw new Error('inventory_variants insert returned nothing');
  return row;
}

export async function updateVariant(
  tx: DbTransaction,
  id: string,
  values: UpdateVariantValues,
): Promise<InventoryVariantRow> {
  const [row] = await tx
    .update(inventoryVariants)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(inventoryVariants.id, id))
    .returning();
  if (!row) throw new Error('inventory_variants update returned nothing');
  return row;
}

export async function deleteVariant(tx: DbTransaction, id: string): Promise<void> {
  await tx.delete(inventoryVariants).where(eq(inventoryVariants.id, id));
}

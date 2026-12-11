import { and, asc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import {
  inventoryCategories,
  inventoryItems,
  inventoryVariants,
  uniformLoans,
} from '../../db/schema/index.js';
import type { DbExecutor } from '../auth/auth.repository.js';

export interface LowStockVariantRow {
  itemId: string;
  itemName: string;
  categoryId: string;
  categoryName: string;
  loanable: boolean;
  variantId: string;
  variantLabel: string;
  quantity: number;
  minQuantity: number;
  deficit: number;
}

export interface InventorySummaryCounts {
  lowStockCount: number;
  openLoansCount: number;
}

/**
 * SQL twin of `isLowStock` in `@escolinha/shared` (M8-D19), requiring both the variant and its
 * parent item to be active, `min_quantity > 0`, and `quantity < min_quantity`.
 */
const lowStockCondition = () =>
  and(
    eq(inventoryVariants.active, true),
    eq(inventoryItems.active, true),
    gt(inventoryVariants.minQuantity, 0),
    lt(inventoryVariants.quantity, inventoryVariants.minQuantity),
  );

/**
 * Lists all active variants of active items below their minimum stock, ordered by largest
 * deficit first with a deterministic tie-break on item name, variant label, and variant id.
 */
export async function listLowStockVariants(db: DbExecutor): Promise<LowStockVariantRow[]> {
  return db
    .select({
      itemId: inventoryItems.id,
      itemName: inventoryItems.name,
      categoryId: inventoryItems.categoryId,
      categoryName: inventoryCategories.name,
      loanable: inventoryItems.loanable,
      variantId: inventoryVariants.id,
      variantLabel: inventoryVariants.label,
      quantity: inventoryVariants.quantity,
      minQuantity: inventoryVariants.minQuantity,
      deficit: sql<number>`(${inventoryVariants.minQuantity} - ${inventoryVariants.quantity})::int`,
    })
    .from(inventoryVariants)
    .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryVariants.itemId))
    .innerJoin(inventoryCategories, eq(inventoryCategories.id, inventoryItems.categoryId))
    .where(lowStockCondition())
    .orderBy(
      sql`(${inventoryVariants.minQuantity} - ${inventoryVariants.quantity}) DESC`,
      asc(inventoryItems.name),
      asc(inventoryVariants.label),
      asc(inventoryVariants.id),
    );
}

/**
 * Returns panel summary counts: low-stock variants (matching `lowStockCondition`) and open
 * uniform loans (`closed_at IS NULL`).
 */
export async function getInventorySummaryCounts(db: DbExecutor): Promise<InventorySummaryCounts> {
  const [[lowStockRow], [openLoansRow]] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(inventoryVariants)
      .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryVariants.itemId))
      .where(lowStockCondition()),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(uniformLoans)
      .where(isNull(uniformLoans.closedAt)),
  ]);

  return {
    lowStockCount: lowStockRow?.n ?? 0,
    openLoansCount: openLoansRow?.n ?? 0,
  };
}

import type { StockMovementKind, StockMovementReason } from '@escolinha/shared';
import { and, desc, eq, or, sql, type SQL } from 'drizzle-orm';
import {
  inventoryItems,
  inventoryVariants,
  people,
  stockMovements,
  users,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export interface StockMovementCursor {
  createdAt: string;
  id: string;
}

export interface LockedVariantWithItem {
  id: string;
  itemId: string;
  label: string;
  active: boolean;
  itemName: string;
  itemLoanable: boolean;
  itemActive: boolean;
}

export interface StockMovementViewRow {
  id: string;
  variantId: string;
  variantLabel: string;
  itemId: string;
  itemName: string;
  kind: StockMovementKind;
  reason: StockMovementReason;
  delta: number;
  quantityAfter: number;
  note: string | null;
  loanId: string | null;
  createdByUserId: string;
  createdByName: string;
  createdAt: Date;
  createdAtCursor: string;
}

const movementViewSelectFields = {
  id: stockMovements.id,
  variantId: stockMovements.variantId,
  variantLabel: inventoryVariants.label,
  itemId: inventoryItems.id,
  itemName: inventoryItems.name,
  kind: stockMovements.kind,
  reason: stockMovements.reason,
  delta: stockMovements.delta,
  quantityAfter: stockMovements.quantityAfter,
  note: stockMovements.note,
  loanId: stockMovements.loanId,
  createdByUserId: stockMovements.createdBy,
  createdByName: people.fullName,
  createdAt: stockMovements.createdAt,
  createdAtCursor: sql<string>`to_char(${stockMovements.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
};

/**
 * Locks the variant row (`FOR UPDATE`) and loads its parent item metadata (`loanable`, `name`)
 * inside a transaction. Serializes concurrent movements and variant/item deletes without locking
 * `inventory_items` (preventing deadlocks with item/variant delete lock order).
 */
export async function lockVariantWithItem(
  tx: DbTransaction,
  variantId: string,
): Promise<LockedVariantWithItem | undefined> {
  const [locked] = await tx
    .select({
      id: inventoryVariants.id,
      itemId: inventoryVariants.itemId,
      label: inventoryVariants.label,
      active: inventoryVariants.active,
    })
    .from(inventoryVariants)
    .where(eq(inventoryVariants.id, variantId))
    .for('update');
  if (!locked) return undefined;

  const [item] = await tx
    .select({
      name: inventoryItems.name,
      loanable: inventoryItems.loanable,
      active: inventoryItems.active,
    })
    .from(inventoryItems)
    .where(eq(inventoryItems.id, locked.itemId));
  if (!item) return undefined;

  return {
    ...locked,
    itemName: item.name,
    itemLoanable: item.loanable,
    itemActive: item.active,
  };
}

export async function findMovementViewById(
  db: DbExecutor,
  id: string,
): Promise<StockMovementViewRow | undefined> {
  const [row] = await db
    .select(movementViewSelectFields)
    .from(stockMovements)
    .innerJoin(inventoryVariants, eq(inventoryVariants.id, stockMovements.variantId))
    .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryVariants.itemId))
    .innerJoin(users, eq(users.id, stockMovements.createdBy))
    .innerJoin(people, eq(people.id, users.personId))
    .where(eq(stockMovements.id, id));
  return row;
}

function movementCursorCondition(cursor: StockMovementCursor): SQL {
  return or(
    sql`${stockMovements.createdAt} < ${cursor.createdAt}::timestamptz`,
    and(
      sql`${stockMovements.createdAt} = ${cursor.createdAt}::timestamptz`,
      sql`${stockMovements.id} < ${cursor.id}::uuid`,
    ),
  )!;
}

export async function listStockMovementRows(
  db: DbExecutor,
  options: {
    variantId?: string | undefined;
    itemId?: string | undefined;
    kind?: StockMovementKind | undefined;
    cursor?: StockMovementCursor | undefined;
    limit: number;
  },
): Promise<StockMovementViewRow[]> {
  const conditions: SQL[] = [];
  if (options.variantId !== undefined) {
    conditions.push(eq(stockMovements.variantId, options.variantId));
  }
  if (options.itemId !== undefined) {
    conditions.push(eq(inventoryVariants.itemId, options.itemId));
  }
  if (options.kind !== undefined) {
    conditions.push(eq(stockMovements.kind, options.kind));
  }
  if (options.cursor !== undefined) {
    conditions.push(movementCursorCondition(options.cursor));
  }

  return db
    .select(movementViewSelectFields)
    .from(stockMovements)
    .innerJoin(inventoryVariants, eq(inventoryVariants.id, stockMovements.variantId))
    .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryVariants.itemId))
    .innerJoin(users, eq(users.id, stockMovements.createdBy))
    .innerJoin(people, eq(people.id, users.personId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
    .limit(options.limit);
}

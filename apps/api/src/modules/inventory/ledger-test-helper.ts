import { eq, sql } from 'drizzle-orm';
import { expect } from 'vitest';
import type { DbExecutor } from '../auth/auth.repository.js';
import { inventoryVariants, stockMovements } from '../../db/schema/index.js';

/**
 * Reusable ledger invariant helper (M8-D17, DEV-271):
 * asserts that a variant's stored `quantity` is non-negative and equals the sum of all its
 * `stock_movements.delta` rows.
 */
export async function assertLedgerMatchesQuantity(
  db: DbExecutor,
  variantId: string,
): Promise<number> {
  const [variant] = await db
    .select({ quantity: inventoryVariants.quantity })
    .from(inventoryVariants)
    .where(eq(inventoryVariants.id, variantId));

  expect(variant, `variant ${variantId} should exist`).toBeDefined();
  const quantity = variant!.quantity;
  expect(quantity).toBeGreaterThanOrEqual(0);

  const [sumRow] = await db
    .select({ total: sql<number>`coalesce(sum(${stockMovements.delta}), 0)::int` })
    .from(stockMovements)
    .where(eq(stockMovements.variantId, variantId));

  const deltaSum = sumRow?.total ?? 0;
  expect(deltaSum).toBe(quantity);
  return quantity;
}

/** Asserts the sum-of-deltas invariant for every variant in `variantIds`. */
export async function assertAllLedgersMatchQuantity(
  db: DbExecutor,
  variantIds: readonly string[],
): Promise<void> {
  for (const variantId of variantIds) {
    await assertLedgerMatchesQuantity(db, variantId);
  }
}

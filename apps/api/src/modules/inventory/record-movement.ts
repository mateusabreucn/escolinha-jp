import {
  inventoryErrorLabel,
  isValidMovementDelta,
  type StockMovementKind,
  type StockMovementReason,
} from '@escolinha/shared';
import { HttpError } from '../../http/errors.js';
import type { DbTransaction } from '../auth/auth.repository.js';
import {
  applyVariantQuantityDelta,
  insertStockMovement,
  type StockMovementRow,
} from './inventory.repository.js';

export interface RecordMovementInput {
  variantId: string;
  kind: StockMovementKind;
  reason: StockMovementReason;
  /** Signed non-zero delta matching `kind` (`in`/`return` > 0, `out` < 0, `adjustment` != 0). */
  delta: number;
  note?: string | null;
  loanId?: string | null;
  createdBy: string;
}

export interface RecordMovementResult {
  movement: StockMovementRow;
  quantityAfter: number;
}

/**
 * Shared stock-movement writer (M8-D17, reused by M8-14 and M8-15).
 * Every change to `inventory_variants.quantity` MUST go through this helper in a transaction:
 * it atomically updates `quantity = quantity + delta` guarding `quantity + delta >= 0`, then
 * appends the `stock_movements` row with the resulting `quantity_after`.
 */
export async function recordMovement(
  tx: DbTransaction,
  input: RecordMovementInput,
): Promise<RecordMovementResult> {
  if (!isValidMovementDelta(input.kind, input.delta)) {
    throw new HttpError(400, 'invalid_delta', 'A quantidade informada é inválida para este tipo.');
  }

  const quantityAfter = await applyVariantQuantityDelta(tx, input.variantId, input.delta);
  if (quantityAfter === null) {
    throw new HttpError(409, 'insufficient_stock', inventoryErrorLabel('insufficient_stock'));
  }

  const movement = await insertStockMovement(tx, {
    variantId: input.variantId,
    kind: input.kind,
    reason: input.reason,
    delta: input.delta,
    quantityAfter,
    note: input.note ?? null,
    loanId: input.loanId ?? null,
    createdBy: input.createdBy,
  });

  return { movement, quantityAfter };
}

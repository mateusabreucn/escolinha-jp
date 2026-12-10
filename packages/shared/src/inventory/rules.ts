import type { StockMovementKind, StockMovementReason } from './labels.js';

export interface MovementItemContext {
  loanable: boolean;
}

export interface MovementCheckOptions {
  /** True when the movement is created by a loan route (`POST /loans`, `POST /loans/:id/return`). */
  fromLoan?: boolean;
  /** Optional movement note; required when `reason === 'correction'`. */
  note?: string | null;
}

export type MovementDenialCode = 'loan_route_only' | 'reason_not_allowed' | 'note_required';

export type MovementAllowedResult = { ok: true } | { ok: false; code: MovementDenialCode };

/** Valid `(kind, reason)` pairs (M8-D17). */
export const MOVEMENT_REASONS_BY_KIND: Record<StockMovementKind, readonly StockMovementReason[]> = {
  in: ['purchase', 'donation', 'initial_count', 'other'],
  out: ['used', 'damaged', 'lost', 'other', 'delivery'],
  return: ['loan_return'],
  adjustment: ['correction'],
};

/** Reasons that may only be written through the loan routes (M8-D17). */
export const LOAN_ONLY_REASONS = ['delivery', 'loan_return'] as const;

/**
 * Checks whether a stock movement is allowed (M8-D17):
 * - `(kind, reason)` must be a valid pair (`reason_not_allowed`)
 * - `delivery` and `loan_return` are only allowed from loan routes (`loan_route_only`)
 * - `used` is only allowed for non-loanable items (`reason_not_allowed`)
 * - `correction` requires a non-blank note (`note_required`)
 */
export function movementAllowed(
  kind: StockMovementKind,
  reason: StockMovementReason,
  item: MovementItemContext,
  options?: MovementCheckOptions,
): MovementAllowedResult {
  if (!MOVEMENT_REASONS_BY_KIND[kind].includes(reason)) {
    return { ok: false, code: 'reason_not_allowed' };
  }

  if (
    (kind === 'out' && reason === 'delivery') ||
    (kind === 'return' && reason === 'loan_return')
  ) {
    if (!options?.fromLoan) {
      return { ok: false, code: 'loan_route_only' };
    }
  }

  if (kind === 'out' && reason === 'used' && item.loanable) {
    return { ok: false, code: 'reason_not_allowed' };
  }

  if (reason === 'correction' && (!options?.note || options.note.trim().length === 0)) {
    return { ok: false, code: 'note_required' };
  }

  return { ok: true };
}

/**
 * Converts a request `quantity` into the signed `delta` stored in `stock_movements` (M8-D17):
 * - `in` and `return`: positive integer -> positive delta
 * - `out`: positive integer -> negative delta
 * - `adjustment`: non-zero integer (either sign) -> same delta
 * Returns `null` when `quantity` is not a valid integer or violates the sign rule.
 */
export function movementDelta(kind: StockMovementKind, quantity: number): number | null {
  if (!Number.isInteger(quantity) || quantity === 0) return null;
  switch (kind) {
    case 'in':
    case 'return':
      return quantity > 0 ? quantity : null;
    case 'out':
      return quantity > 0 ? -quantity : null;
    case 'adjustment':
      return quantity;
  }
}

/** Checks the ledger sign invariant for a stored `delta` (M8-D17). */
export function isValidMovementDelta(kind: StockMovementKind, delta: number): boolean {
  if (!Number.isInteger(delta) || delta === 0) return false;
  switch (kind) {
    case 'in':
    case 'return':
      return delta > 0;
    case 'out':
      return delta < 0;
    case 'adjustment':
      return true;
  }
}

export interface LoanQuantities {
  quantity: number;
  returnedQuantity: number;
  lostQuantity: number;
  closedAt?: Date | string | null;
}

/** Units still out with the athlete (M8-D18). */
export function loanOutstanding(loan: LoanQuantities): number {
  return Math.max(0, loan.quantity - loan.returnedQuantity - loan.lostQuantity);
}

/** A loan is closed when `closedAt` is set or `returned + lost` reaches `quantity` (M8-D18). */
export function loanClosed(loan: LoanQuantities): boolean {
  return loan.closedAt != null || loanOutstanding(loan) === 0;
}

/** Whether `n` units may be returned on `loan` (M8-D18). */
export function canReturn(loan: LoanQuantities, n: number): boolean {
  return !loanClosed(loan) && Number.isInteger(n) && n >= 1 && n <= loanOutstanding(loan);
}

/** Whether `n` units may be marked lost on `loan` (M8-D18). */
export function canMarkLost(loan: LoanQuantities, n: number): boolean {
  return !loanClosed(loan) && Number.isInteger(n) && n >= 1 && n <= loanOutstanding(loan);
}

/** Returns the M8-D18 conflict code for a return or lost action on `loan`, or `null` when valid. */
export function loanActionProblem(
  loan: LoanQuantities,
  n: number,
): 'loan_closed' | 'loan_over_return' | null {
  if (loanClosed(loan)) return 'loan_closed';
  if (!Number.isInteger(n) || n < 1 || n > loanOutstanding(loan)) return 'loan_over_return';
  return null;
}

export interface StockVariantLevel {
  active: boolean;
  quantity: number;
  minQuantity: number;
}

/** A variant is low when it is active, `minQuantity > 0`, and `quantity < minQuantity` (M8-D19). */
export function isLowStock(variant: StockVariantLevel): boolean {
  return variant.active && variant.minQuantity > 0 && variant.quantity < variant.minQuantity;
}

/** Units below minimum for a low-stock variant, or `0` when not low (M8-D19). */
export function lowStockDeficit(variant: StockVariantLevel): number {
  return isLowStock(variant) ? variant.minQuantity - variant.quantity : 0;
}

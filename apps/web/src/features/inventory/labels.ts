import {
  LOAN_ONLY_REASONS,
  MOVEMENT_REASONS_BY_KIND,
  inventoryErrorLabel,
  type StockMovementReason,
} from '@escolinha/shared';

export const INVENTORY_TITLE = 'Estoque';
export const INVENTORY_NO_ACCESS = 'Você não tem permissão para ver esta página.';
export const INVENTORY_LOAD_ERROR = 'Não foi possível carregar os itens do estoque.';
export const INVENTORY_ITEM_LOAD_ERROR = 'Não foi possível carregar este item do estoque.';
export const INVENTORY_ITEM_NOT_FOUND = 'Item não encontrado.';
export const INVENTORY_LOW_STOCK_ERROR = 'Não foi possível carregar o estoque baixo.';
export const INVENTORY_MOVEMENTS_ERROR = 'Não foi possível carregar as movimentações.';

export const MANUAL_MOVEMENT_KINDS = ['in', 'out', 'adjustment'] as const;
export type ManualMovementKind = (typeof MANUAL_MOVEMENT_KINDS)[number];

/** `1 tamanho com estoque baixo`, `3 tamanhos com estoque baixo`. */
export function lowStockBadgeLabel(count: number): string {
  return count === 1 ? '1 tamanho com estoque baixo' : `${count} tamanhos com estoque baixo`;
}

const EXTRA_INVENTORY_ERRORS: Record<string, string> = {
  duplicate_item_name: 'Já existe um item ativo com este nome nesta categoria.',
  duplicate_variant_label: 'Já existe uma variação com este rótulo neste item.',
  too_many_variants: 'Este item já atingiu o limite máximo de variações.',
};

/** Maps any inventory API error code to a pt-BR message, including catalog conflict codes. */
export function inventoryUiError(code: string): string {
  return EXTRA_INVENTORY_ERRORS[code] ?? inventoryErrorLabel(code);
}

/**
 * Allowed manual movement reasons for `(kind, loanable)` per M8-D17:
 * - Never offers loan-only reasons (`delivery`, `loan_return`).
 * - Never offers `used` when `loanable === true`.
 */
export function allowedManualReasons(
  kind: ManualMovementKind,
  loanable: boolean,
): StockMovementReason[] {
  const loanOnly: readonly StockMovementReason[] = LOAN_ONLY_REASONS;
  return MOVEMENT_REASONS_BY_KIND[kind].filter((reason) => {
    if (loanOnly.includes(reason)) return false;
    if (kind === 'out' && reason === 'used' && loanable) return false;
    return true;
  });
}

/** Formats a signed movement delta (`+5`, `-2`). */
export function formatSignedDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : `${delta}`;
}

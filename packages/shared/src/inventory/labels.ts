/** Enum values mirror spec M8 §6 S2 (and the schema). Labels are the only Portuguese here. */

export const STOCK_MOVEMENT_KINDS = ['in', 'out', 'return', 'adjustment'] as const;
export type StockMovementKind = (typeof STOCK_MOVEMENT_KINDS)[number];

export const STOCK_MOVEMENT_REASONS = [
  'purchase',
  'donation',
  'initial_count',
  'used',
  'damaged',
  'lost',
  'delivery',
  'loan_return',
  'correction',
  'other',
] as const;
export type StockMovementReason = (typeof STOCK_MOVEMENT_REASONS)[number];

export const INVENTORY_ERROR_CODES = [
  'inactive_category',
  'has_movements',
  'last_variant',
  'insufficient_stock',
  'variant_inactive',
  'loan_route_only',
  'reason_not_allowed',
  'note_required',
  'athlete_inactive',
  'not_loanable',
  'loan_over_return',
  'loan_closed',
] as const;
export type InventoryErrorCode = (typeof INVENTORY_ERROR_CODES)[number];

export const stockMovementKindLabels: Record<StockMovementKind, string> = {
  in: 'Entrada',
  out: 'Saída',
  return: 'Devolução',
  adjustment: 'Ajuste',
};

export const stockMovementReasonLabels: Record<StockMovementReason, string> = {
  purchase: 'Compra',
  donation: 'Doação',
  initial_count: 'Contagem inicial',
  used: 'Uso',
  damaged: 'Danificado',
  lost: 'Perda',
  delivery: 'Entrega de empréstimo',
  loan_return: 'Devolução de empréstimo',
  correction: 'Correção de estoque',
  other: 'Outro',
};

export const inventoryErrorLabels: Record<InventoryErrorCode, string> = {
  inactive_category: 'Esta categoria de estoque está inativa.',
  has_movements: 'Não é possível excluir porque já existem movimentações registradas.',
  last_variant: 'O item precisa manter pelo menos uma variação.',
  insufficient_stock: 'Estoque insuficiente para esta quantidade.',
  variant_inactive: 'Esta variação está inativa e não aceita movimentações ou empréstimos.',
  loan_route_only:
    'Entregas e devoluções de uniforme devem ser registradas pela tela de empréstimos.',
  reason_not_allowed: 'Este motivo não é permitido para este tipo de movimentação ou item.',
  note_required: 'Informe uma observação para registrar a correção de estoque.',
  athlete_inactive: 'Não é possível emprestar uniforme para um atleta inativo.',
  not_loanable: 'Este item não está marcado para empréstimo.',
  loan_over_return: 'A quantidade informada é maior do que a que ainda está emprestada.',
  loan_closed: 'Este empréstimo já foi encerrado.',
};

const GENERIC_INVENTORY_ERROR = 'Não foi possível concluir a ação. Tente novamente.';

/** The pt-BR message for an inventory error code, or a plain fallback when unknown. */
export function inventoryErrorLabel(code: string): string {
  return (inventoryErrorLabels as Record<string, string>)[code] ?? GENERIC_INVENTORY_ERROR;
}

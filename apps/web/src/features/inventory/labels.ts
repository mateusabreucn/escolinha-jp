import {
  LOAN_ONLY_REASONS,
  MOVEMENT_REASONS_BY_KIND,
  inventoryErrorLabel,
  loanClosed,
  localDay,
  type LoanQuantities,
  type StockMovementReason,
} from '@escolinha/shared';
import { todayInBrazil } from '@/lib/format-day';

export const INVENTORY_TITLE = 'Estoque';
export const INVENTORY_NO_ACCESS = 'Você não tem permissão para ver esta página.';
export const INVENTORY_LOAD_ERROR = 'Não foi possível carregar os itens do estoque.';
export const INVENTORY_ITEM_LOAD_ERROR = 'Não foi possível carregar este item do estoque.';
export const INVENTORY_ITEM_NOT_FOUND = 'Item não encontrado.';
export const INVENTORY_LOW_STOCK_ERROR = 'Não foi possível carregar o estoque baixo.';
export const INVENTORY_MOVEMENTS_ERROR = 'Não foi possível carregar as movimentações.';
export const INVENTORY_LOANS_ERROR = 'Não foi possível carregar os empréstimos.';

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

function dayToUtcMs(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1);
}

/** Whole calendar days elapsed between `lentAtIso` and `now` in Rio Verde (`America/Sao_Paulo`). */
export function daysSinceLent(lentAtIso: string, now: Date = new Date()): number {
  const startDay = localDay(new Date(lentAtIso));
  const today = todayInBrazil(now);
  const diff = Math.round((dayToUtcMs(today) - dayToUtcMs(startDay)) / 86_400_000);
  return Math.max(0, diff);
}

/** Human-readable elapsed days since delivery: `Hoje`, `Há 1 dia`, `Há 5 dias`. */
export function formatDaysSinceLent(lentAtIso: string, now: Date = new Date()): string {
  const days = daysSinceLent(lentAtIso, now);
  if (days === 0) return 'Hoje';
  return days === 1 ? 'Há 1 dia' : `Há ${days} dias`;
}

/**
 * Summarises loan quantity progress in pt-BR, e.g.:
 * - `3 un.` (nothing returned/lost yet)
 * - `devolvidos 1 de 3` (partial return)
 * - `perdidos 1 de 2` (partial/full loss)
 * - `devolvidos 1 de 3 · perdidos 1` (both)
 */
export function loanProgressText(loan: LoanQuantities): string {
  const parts: string[] = [];
  if (loan.returnedQuantity > 0) {
    parts.push(`devolvidos ${loan.returnedQuantity} de ${loan.quantity}`);
  }
  if (loan.lostQuantity > 0) {
    parts.push(
      parts.length > 0
        ? `perdidos ${loan.lostQuantity}`
        : `perdidos ${loan.lostQuantity} de ${loan.quantity}`,
    );
  }
  if (parts.length > 0) return parts.join(' · ');
  return loan.quantity === 1 ? '1 un.' : `${loan.quantity} un.`;
}

/** Status label and badge tone for a uniform loan. */
export function loanStatusInfo(loan: LoanQuantities): {
  label: string;
  tone: 'accent' | 'danger' | 'neutral';
} {
  if (!loanClosed(loan)) return { label: 'Em aberto', tone: 'accent' };
  if (loan.lostQuantity === loan.quantity) return { label: 'Perdido', tone: 'danger' };
  if (loan.returnedQuantity === loan.quantity) return { label: 'Devolvido', tone: 'neutral' };
  return { label: 'Encerrado', tone: 'neutral' };
}

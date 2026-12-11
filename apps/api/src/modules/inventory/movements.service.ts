import {
  can,
  inventoryErrorLabel,
  movementAllowed,
  movementDelta,
  type Actor,
  type StockMovementBody,
} from '@escolinha/shared';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import type {
  StockMovementDto,
  StockMovementsListQuery,
  StockMovementsListResponse,
} from './inventory.schemas.js';
import {
  findMovementViewById,
  listStockMovementRows,
  lockVariantWithItem,
  type StockMovementCursor,
  type StockMovementViewRow,
} from './movements.repository.js';
import { recordMovement } from './record-movement.js';

const MOVEMENTS_PAGE_SIZE = 50;

const variantNotFound = () => notFound('not_found', 'Variação não encontrada.');

const movementCursorSchema = z.object({
  createdAt: z.iso.datetime(),
  id: z.uuid(),
});

function encodeMovementCursor(row: StockMovementViewRow): string {
  const payload: StockMovementCursor = {
    createdAt: row.createdAtCursor,
    id: row.id,
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeMovementCursor(raw: string): StockMovementCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    const result = movementCursorSchema.safeParse(parsed);
    if (!result.success) {
      throw new HttpError(400, 'validation_failed', 'Cursor de paginação inválido.');
    }
    return result.data;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'validation_failed', 'Cursor de paginação inválido.');
  }
}

function toMovementDto(row: StockMovementViewRow): StockMovementDto {
  return {
    id: row.id,
    variantId: row.variantId,
    variantLabel: row.variantLabel,
    itemId: row.itemId,
    itemName: row.itemName,
    kind: row.kind,
    reason: row.reason,
    delta: row.delta,
    quantityAfter: row.quantityAfter,
    note: row.note,
    loanId: row.loanId,
    createdBy: {
      userId: row.createdByUserId,
      name: row.createdByName,
    },
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Records a manual stock movement (`POST /inventory/variants/:id/movements`, M8-D17).
 * Enforces permission, variant active state, `(kind, reason, loanable, note)` rules, and the
 * atomic single-statement no-oversell update in `recordMovement`. No audit row is written
 * because `stock_movements` is itself an append-only ledger.
 */
export async function createStockMovement(
  db: Db,
  actor: Actor,
  variantId: string,
  input: StockMovementBody,
): Promise<StockMovementDto> {
  if (!can(actor, 'stockMovements.record')) throw forbidden();

  const delta = movementDelta(input.kind, input.quantity);
  if (delta === null) {
    throw new HttpError(400, 'invalid_delta', 'A quantidade informada é inválida para este tipo.');
  }

  return db.transaction(async (tx) => {
    const variant = await lockVariantWithItem(tx, variantId);
    if (!variant) throw variantNotFound();
    if (!variant.active || !variant.itemActive) {
      throw new HttpError(409, 'variant_inactive', inventoryErrorLabel('variant_inactive'));
    }

    const check = movementAllowed(
      input.kind,
      input.reason,
      { loanable: variant.itemLoanable },
      { fromLoan: false, note: input.note ?? null },
    );
    if (!check.ok) {
      const status = check.code === 'note_required' ? 400 : 409;
      throw new HttpError(status, check.code, inventoryErrorLabel(check.code));
    }

    const { movement } = await recordMovement(tx, {
      variantId,
      kind: input.kind,
      reason: input.reason,
      delta,
      note: input.note ?? null,
      loanId: null,
      createdBy: actor.userId,
    });

    const view = await findMovementViewById(tx, movement.id);
    if (!view) throw new Error('stock movement view not found after insert');
    return toMovementDto(view);
  });
}

/** Lists the append-only stock ledger newest first with cursor pagination (M8-D17, M8-D24). */
export async function listStockMovements(
  db: Db,
  actor: Actor,
  query: StockMovementsListQuery,
): Promise<StockMovementsListResponse> {
  if (!can(actor, 'stockMovements.list')) throw forbidden();

  const cursor = query.cursor !== undefined ? decodeMovementCursor(query.cursor) : undefined;
  const rows = await listStockMovementRows(db, {
    variantId: query.variantId,
    itemId: query.itemId,
    kind: query.kind,
    cursor,
    limit: MOVEMENTS_PAGE_SIZE + 1,
  });

  const hasMore = rows.length > MOVEMENTS_PAGE_SIZE;
  const page = hasMore ? rows.slice(0, MOVEMENTS_PAGE_SIZE) : rows;
  const lastRow = page[page.length - 1];

  return {
    items: page.map(toMovementDto),
    nextCursor: hasMore && lastRow ? encodeMovementCursor(lastRow) : null,
  };
}

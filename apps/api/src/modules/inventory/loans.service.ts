import {
  can,
  inventoryErrorLabel,
  loanActionProblem,
  loanOutstanding,
  localDay,
  startOfLocalDay,
  type Actor,
  type LoanCreateBody,
  type LoanLostBody,
  type LoanReturnBody,
} from '@escolinha/shared';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type {
  AthleteLoanDto,
  AthleteLoansListResponse,
  LoanDto,
  LoansListQuery,
  LoansListResponse,
} from './inventory.schemas.js';
import {
  findAthleteForLoan,
  findLoanViewById,
  insertLoan,
  listAthleteLoanRows,
  listLoanRows,
  lockLoanRow,
  updateLoanCounters,
  type AthleteLoanViewRow,
  type LoanCursor,
  type LoanViewRow,
  type UniformLoanRow,
} from './loans.repository.js';
import { lockVariantWithItem } from './movements.repository.js';
import { recordMovement } from './record-movement.js';

const LOANS_PAGE_SIZE = 50;

const athleteNotFound = () => notFound('not_found', 'Atleta não encontrado.');
const variantNotFound = () => notFound('not_found', 'Variação não encontrada.');
const loanNotFound = () => notFound('not_found', 'Empréstimo não encontrado.');

const loanCursorSchema = z.object({
  isClosed: z.boolean(),
  lentAt: z.iso.datetime(),
  id: z.uuid(),
});

export interface LoanActionContext {
  ip: string | null;
  now: () => Date;
}

function encodeLoanCursor(row: LoanViewRow): string {
  const payload: LoanCursor = {
    isClosed: row.closedAt !== null,
    lentAt: row.lentAtCursor,
    id: row.id,
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeLoanCursor(raw: string): LoanCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    const result = loanCursorSchema.safeParse(parsed);
    if (!result.success) {
      throw new HttpError(400, 'validation_failed', 'Cursor de paginação inválido.');
    }
    return result.data;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'validation_failed', 'Cursor de paginação inválido.');
  }
}

function toLoanDto(row: LoanViewRow): LoanDto {
  return {
    id: row.id,
    athleteId: row.athleteId,
    athleteName: row.athleteName,
    athleteInactive:
      (row.athleteStatus !== 'active' && row.athleteStatus !== 'on_leave') ||
      row.athletePersonDeletedAt !== null,
    itemId: row.itemId,
    itemName: row.itemName,
    variantId: row.variantId,
    variantLabel: row.variantLabel,
    quantity: row.quantity,
    returnedQuantity: row.returnedQuantity,
    lostQuantity: row.lostQuantity,
    outstandingQuantity: loanOutstanding(row),
    note: row.note,
    lentBy: {
      userId: row.lentByUserId,
      name: row.lentByName,
    },
    lentAt: row.lentAt.toISOString(),
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function toAthleteLoanDto(row: AthleteLoanViewRow): AthleteLoanDto {
  return {
    id: row.id,
    itemName: row.itemName,
    variantLabel: row.variantLabel,
    quantity: row.quantity,
    returnedQuantity: row.returnedQuantity,
    lostQuantity: row.lostQuantity,
    outstandingQuantity: loanOutstanding(row),
    note: row.note,
    lentAt: row.lentAt.toISOString(),
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
  };
}

function loanAuditSnapshot(row: UniformLoanRow): Record<string, unknown> {
  return {
    athleteId: row.athleteId,
    variantId: row.variantId,
    quantity: row.quantity,
    returnedQuantity: row.returnedQuantity,
    lostQuantity: row.lostQuantity,
    note: row.note,
    lentAt: row.lentAt.toISOString(),
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
  };
}

/**
 * Delivers a uniform loan (`POST /api/loans`, M8-D18).
 * Writes the `uniform_loans` row, the `out` / `delivery` movement, and the `loan.create` audit
 * row inside a single transaction; any stock shortage rolls back everything.
 */
export async function createLoan(
  db: Db,
  actor: Actor,
  input: LoanCreateBody,
  ctx: LoanActionContext,
): Promise<LoanDto> {
  if (!can(actor, 'loans.create')) throw forbidden();

  const currentNow = ctx.now();
  let lentAt = currentNow;
  if (input.lentOn !== undefined && input.lentOn !== null) {
    if (input.lentOn > localDay(currentNow)) {
      throw new HttpError(
        400,
        'validation_failed',
        'A data do empréstimo não pode estar no futuro.',
      );
    }
    lentAt = startOfLocalDay(input.lentOn);
  }

  return db.transaction(async (tx) => {
    const athlete = await findAthleteForLoan(tx, input.athleteId);
    if (!athlete) throw athleteNotFound();
    if (
      (athlete.status !== 'active' && athlete.status !== 'on_leave') ||
      athlete.personDeletedAt !== null
    ) {
      throw new HttpError(409, 'athlete_inactive', inventoryErrorLabel('athlete_inactive'));
    }

    const variant = await lockVariantWithItem(tx, input.variantId);
    if (!variant) throw variantNotFound();
    if (!variant.active || !variant.itemActive) {
      throw new HttpError(409, 'variant_inactive', inventoryErrorLabel('variant_inactive'));
    }
    if (!variant.itemLoanable) {
      throw new HttpError(409, 'not_loanable', inventoryErrorLabel('not_loanable'));
    }

    const loan = await insertLoan(tx, {
      athleteId: athlete.id,
      variantId: variant.id,
      quantity: input.quantity,
      note: input.note ?? null,
      lentBy: actor.userId,
      lentAt,
    });

    const { movement } = await recordMovement(tx, {
      variantId: variant.id,
      kind: 'out',
      reason: 'delivery',
      delta: -input.quantity,
      note: input.note ?? null,
      loanId: loan.id,
      createdBy: actor.userId,
    });

    await recordAudit(tx, {
      actor,
      action: 'loan.create',
      entity: 'uniform_loan',
      entityId: loan.id,
      after: {
        ...loanAuditSnapshot(loan),
        movementId: movement.id,
      },
      ip: ctx.ip,
    });

    const view = await findLoanViewById(tx, loan.id);
    if (!view) throw new Error('uniform loan view not found after insert');
    return toLoanDto(view);
  });
}

/**
 * Records a full or partial return (`POST /api/loans/:id/return`, M8-D18).
 * Always takes `variantId` from the locked loan row so the return movement matches the delivery.
 */
export async function returnLoan(
  db: Db,
  actor: Actor,
  loanId: string,
  input: LoanReturnBody,
  ctx: LoanActionContext,
): Promise<LoanDto> {
  if (!can(actor, 'loans.return')) throw forbidden();

  return db.transaction(async (tx) => {
    const loan = await lockLoanRow(tx, loanId);
    if (!loan) throw loanNotFound();

    const problem = loanActionProblem(loan, input.quantity);
    if (problem !== null) {
      throw new HttpError(409, problem, inventoryErrorLabel(problem));
    }

    const { movement } = await recordMovement(tx, {
      variantId: loan.variantId,
      kind: 'return',
      reason: 'loan_return',
      delta: input.quantity,
      loanId: loan.id,
      createdBy: actor.userId,
    });

    const nextReturned = loan.returnedQuantity + input.quantity;
    const closedAt = nextReturned + loan.lostQuantity === loan.quantity ? ctx.now() : null;

    const updated = await updateLoanCounters(tx, loan.id, {
      returnedQuantity: nextReturned,
      closedAt,
    });

    await recordAudit(tx, {
      actor,
      action: 'loan.return',
      entity: 'uniform_loan',
      entityId: loan.id,
      before: loanAuditSnapshot(loan),
      after: {
        ...loanAuditSnapshot(updated),
        returnedNow: input.quantity,
        movementId: movement.id,
      },
      ip: ctx.ip,
    });

    const view = await findLoanViewById(tx, loan.id);
    if (!view) throw new Error('uniform loan view not found after return');
    return toLoanDto(view);
  });
}

/**
 * Marks units on a loan as lost (`POST /api/loans/:id/lost`, M8-D18).
 * Raises `lost_quantity` and moves no stock (the units already left on delivery).
 */
export async function markLoanLost(
  db: Db,
  actor: Actor,
  loanId: string,
  input: LoanLostBody,
  ctx: LoanActionContext,
): Promise<LoanDto> {
  if (!can(actor, 'loans.markLost')) throw forbidden();

  return db.transaction(async (tx) => {
    const loan = await lockLoanRow(tx, loanId);
    if (!loan) throw loanNotFound();

    const problem = loanActionProblem(loan, input.quantity);
    if (problem !== null) {
      throw new HttpError(409, problem, inventoryErrorLabel(problem));
    }

    const nextLost = loan.lostQuantity + input.quantity;
    const closedAt = loan.returnedQuantity + nextLost === loan.quantity ? ctx.now() : null;

    const updated = await updateLoanCounters(tx, loan.id, {
      lostQuantity: nextLost,
      closedAt,
    });

    await recordAudit(tx, {
      actor,
      action: 'loan.lost',
      entity: 'uniform_loan',
      entityId: loan.id,
      before: loanAuditSnapshot(loan),
      after: {
        ...loanAuditSnapshot(updated),
        lostNow: input.quantity,
        lossNote: input.note,
      },
      ip: ctx.ip,
    });

    const view = await findLoanViewById(tx, loan.id);
    if (!view) throw new Error('uniform loan view not found after lost');
    return toLoanDto(view);
  });
}

/** Lists uniform loans for staff (`GET /api/loans`, M8-D18, M8-D24): oldest open first. */
export async function listLoans(
  db: Db,
  actor: Actor,
  query: LoansListQuery,
): Promise<LoansListResponse> {
  if (!can(actor, 'loans.list')) throw forbidden();

  const cursor = query.cursor !== undefined ? decodeLoanCursor(query.cursor) : undefined;
  const rows = await listLoanRows(db, {
    status: query.status,
    athleteId: query.athleteId,
    itemId: query.itemId,
    cursor,
    limit: LOANS_PAGE_SIZE + 1,
  });

  const hasMore = rows.length > LOANS_PAGE_SIZE;
  const page = hasMore ? rows.slice(0, LOANS_PAGE_SIZE) : rows;
  const lastRow = page[page.length - 1];

  return {
    items: page.map(toLoanDto),
    nextCursor: hasMore && lastRow ? encodeLoanCursor(lastRow) : null,
  };
}

/**
 * Lists one athlete's uniform loans (`GET /api/athletes/:id/loans`, M8-D20).
 * Allowed only for staff, the athlete (self), and linked guardians; everyone else (coaches,
 * other families, no-role) gets 404 so existence is never revealed.
 */
export async function listAthleteLoans(
  db: Db,
  actor: Actor,
  athleteId: string,
): Promise<AthleteLoansListResponse> {
  const athlete = await findAthleteForLoan(db, athleteId);
  if (!athlete || !can(actor, 'athleteLoans.read', { athleteId: athlete.id })) {
    throw athleteNotFound();
  }

  const rows = await listAthleteLoanRows(db, athlete.id);
  return {
    items: rows.map(toAthleteLoanDto),
  };
}

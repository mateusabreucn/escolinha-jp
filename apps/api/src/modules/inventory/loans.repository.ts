import { and, asc, eq, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  athletes,
  inventoryItems,
  inventoryVariants,
  people,
  uniformLoans,
  users,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type UniformLoanRow = typeof uniformLoans.$inferSelect;

export interface LoanCursor {
  isClosed: boolean;
  lentAt: string;
  id: string;
}

export interface AthleteForLoanRow {
  id: string;
  status: (typeof athletes.$inferSelect)['status'];
  personDeletedAt: Date | null;
}

export interface LoanViewRow {
  id: string;
  athleteId: string;
  athleteName: string;
  athleteStatus: (typeof athletes.$inferSelect)['status'];
  athletePersonDeletedAt: Date | null;
  itemId: string;
  itemName: string;
  variantId: string;
  variantLabel: string;
  quantity: number;
  returnedQuantity: number;
  lostQuantity: number;
  note: string | null;
  lentByUserId: string;
  lentByName: string;
  lentAt: Date;
  lentAtCursor: string;
  closedAt: Date | null;
  createdAt: Date;
}

export interface AthleteLoanViewRow {
  id: string;
  itemName: string;
  variantLabel: string;
  quantity: number;
  returnedQuantity: number;
  lostQuantity: number;
  note: string | null;
  lentAt: Date;
  closedAt: Date | null;
}

export interface InsertLoanValues {
  athleteId: string;
  variantId: string;
  quantity: number;
  note: string | null;
  lentBy: string;
  lentAt: Date;
}

const athletePeople = alias(people, 'athlete_people');
const lentByPeople = alias(people, 'lent_by_people');

const loanViewSelectFields = {
  id: uniformLoans.id,
  athleteId: uniformLoans.athleteId,
  athleteName: athletePeople.fullName,
  athleteStatus: athletes.status,
  athletePersonDeletedAt: athletePeople.deletedAt,
  itemId: inventoryItems.id,
  itemName: inventoryItems.name,
  variantId: uniformLoans.variantId,
  variantLabel: inventoryVariants.label,
  quantity: uniformLoans.quantity,
  returnedQuantity: uniformLoans.returnedQuantity,
  lostQuantity: uniformLoans.lostQuantity,
  note: uniformLoans.note,
  lentByUserId: uniformLoans.lentBy,
  lentByName: lentByPeople.fullName,
  lentAt: uniformLoans.lentAt,
  lentAtCursor: sql<string>`to_char(${uniformLoans.lentAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
  closedAt: uniformLoans.closedAt,
  createdAt: uniformLoans.createdAt,
};

export async function findAthleteForLoan(
  db: DbExecutor,
  athleteId: string,
): Promise<AthleteForLoanRow | undefined> {
  const [row] = await db
    .select({
      id: athletes.id,
      status: athletes.status,
      personDeletedAt: people.deletedAt,
    })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(eq(athletes.id, athleteId));
  return row;
}

export async function insertLoan(
  tx: DbTransaction,
  values: InsertLoanValues,
): Promise<UniformLoanRow> {
  const [row] = await tx
    .insert(uniformLoans)
    .values({
      athleteId: values.athleteId,
      variantId: values.variantId,
      quantity: values.quantity,
      returnedQuantity: 0,
      lostQuantity: 0,
      note: values.note,
      lentBy: values.lentBy,
      lentAt: values.lentAt,
      closedAt: null,
    })
    .returning();
  if (!row) throw new Error('uniform_loans insert returned nothing');
  return row;
}

export async function lockLoanRow(
  tx: DbTransaction,
  loanId: string,
): Promise<UniformLoanRow | undefined> {
  const [row] = await tx
    .select()
    .from(uniformLoans)
    .where(eq(uniformLoans.id, loanId))
    .for('update');
  return row;
}

export async function updateLoanCounters(
  tx: DbTransaction,
  loanId: string,
  values: {
    returnedQuantity?: number;
    lostQuantity?: number;
    closedAt: Date | null;
  },
): Promise<UniformLoanRow> {
  const [row] = await tx
    .update(uniformLoans)
    .set(values)
    .where(eq(uniformLoans.id, loanId))
    .returning();
  if (!row) throw new Error('uniform_loans update returned nothing');
  return row;
}

export async function findLoanViewById(
  db: DbExecutor,
  id: string,
): Promise<LoanViewRow | undefined> {
  const [row] = await db
    .select(loanViewSelectFields)
    .from(uniformLoans)
    .innerJoin(athletes, eq(athletes.id, uniformLoans.athleteId))
    .innerJoin(athletePeople, eq(athletePeople.id, athletes.personId))
    .innerJoin(inventoryVariants, eq(inventoryVariants.id, uniformLoans.variantId))
    .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryVariants.itemId))
    .innerJoin(users, eq(users.id, uniformLoans.lentBy))
    .innerJoin(lentByPeople, eq(lentByPeople.id, users.personId))
    .where(eq(uniformLoans.id, id));
  return row;
}

function loanCursorCondition(status: 'open' | 'all', cursor: LoanCursor): SQL {
  const afterTimeOrId = or(
    sql`${uniformLoans.lentAt} > ${cursor.lentAt}::timestamptz`,
    and(
      sql`${uniformLoans.lentAt} = ${cursor.lentAt}::timestamptz`,
      sql`${uniformLoans.id} > ${cursor.id}::uuid`,
    ),
  )!;

  if (status === 'open') {
    return afterTimeOrId;
  }

  if (!cursor.isClosed) {
    return or(and(isNull(uniformLoans.closedAt), afterTimeOrId), isNotNull(uniformLoans.closedAt))!;
  }

  return and(isNotNull(uniformLoans.closedAt), afterTimeOrId)!;
}

export async function listLoanRows(
  db: DbExecutor,
  options: {
    status: 'open' | 'all';
    athleteId?: string | undefined;
    itemId?: string | undefined;
    cursor?: LoanCursor | undefined;
    limit: number;
  },
): Promise<LoanViewRow[]> {
  const conditions: SQL[] = [];
  if (options.status === 'open') {
    conditions.push(isNull(uniformLoans.closedAt));
  }
  if (options.athleteId !== undefined) {
    conditions.push(eq(uniformLoans.athleteId, options.athleteId));
  }
  if (options.itemId !== undefined) {
    conditions.push(eq(inventoryVariants.itemId, options.itemId));
  }
  if (options.cursor !== undefined) {
    conditions.push(loanCursorCondition(options.status, options.cursor));
  }

  const orderBy =
    options.status === 'open'
      ? [asc(uniformLoans.lentAt), asc(uniformLoans.id)]
      : [
          sql`(${uniformLoans.closedAt} is not null) asc`,
          asc(uniformLoans.lentAt),
          asc(uniformLoans.id),
        ];

  return db
    .select(loanViewSelectFields)
    .from(uniformLoans)
    .innerJoin(athletes, eq(athletes.id, uniformLoans.athleteId))
    .innerJoin(athletePeople, eq(athletePeople.id, athletes.personId))
    .innerJoin(inventoryVariants, eq(inventoryVariants.id, uniformLoans.variantId))
    .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryVariants.itemId))
    .innerJoin(users, eq(users.id, uniformLoans.lentBy))
    .innerJoin(lentByPeople, eq(lentByPeople.id, users.personId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(...orderBy)
    .limit(options.limit);
}

/** Narrow query for `GET /api/athletes/:id/loans`: open loans oldest first, then closed loans oldest first. */
export async function listAthleteLoanRows(
  db: DbExecutor,
  athleteId: string,
): Promise<AthleteLoanViewRow[]> {
  return db
    .select({
      id: uniformLoans.id,
      itemName: inventoryItems.name,
      variantLabel: inventoryVariants.label,
      quantity: uniformLoans.quantity,
      returnedQuantity: uniformLoans.returnedQuantity,
      lostQuantity: uniformLoans.lostQuantity,
      note: uniformLoans.note,
      lentAt: uniformLoans.lentAt,
      closedAt: uniformLoans.closedAt,
    })
    .from(uniformLoans)
    .innerJoin(inventoryVariants, eq(inventoryVariants.id, uniformLoans.variantId))
    .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryVariants.itemId))
    .where(eq(uniformLoans.athleteId, athleteId))
    .orderBy(
      sql`(${uniformLoans.closedAt} is not null) asc`,
      asc(uniformLoans.lentAt),
      asc(uniformLoans.id),
    );
}

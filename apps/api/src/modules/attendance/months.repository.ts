import { and, asc, eq, gt, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  athletes,
  attendanceMonthReopenings,
  attendanceSessions,
  auditLogs,
  people,
  users,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

// Month reopenings (M6-D12). `month` is always the first day of the month, `YYYY-MM-01`.

export type ReopeningRow = typeof attendanceMonthReopenings.$inferSelect;

export interface ReopeningView {
  row: ReopeningRow;
  reopenerName: string;
  closerName: string | null;
}

const reopenerUser = alias(users, 'reopener_user');
const reopenerPerson = alias(people, 'reopener_person');
const closerUser = alias(users, 'closer_user');
const closerPerson = alias(people, 'closer_person');

/** Every reopening of the month, oldest first, with the names of who reopened and closed it. */
export async function reopeningsOf(db: DbExecutor, month: string): Promise<ReopeningView[]> {
  return db
    .select({
      row: attendanceMonthReopenings,
      reopenerName: reopenerPerson.fullName,
      closerName: closerPerson.fullName,
    })
    .from(attendanceMonthReopenings)
    .innerJoin(reopenerUser, eq(reopenerUser.id, attendanceMonthReopenings.reopenedBy))
    .innerJoin(reopenerPerson, eq(reopenerPerson.id, reopenerUser.personId))
    .leftJoin(closerUser, eq(closerUser.id, attendanceMonthReopenings.closedBy))
    .leftJoin(closerPerson, eq(closerPerson.id, closerUser.personId))
    .where(eq(attendanceMonthReopenings.month, month))
    .orderBy(asc(attendanceMonthReopenings.reopenedAt), asc(attendanceMonthReopenings.id));
}

/**
 * The reopening of the month nobody closed (perhaps past its `closes_at`), locked for update: it
 * waits for every write holding its share lock (`shareLockOpenReopening`).
 */
export async function lockUnclosedReopening(
  tx: DbTransaction,
  month: string,
): Promise<ReopeningRow | undefined> {
  const [row] = await tx
    .select()
    .from(attendanceMonthReopenings)
    .where(
      and(eq(attendanceMonthReopenings.month, month), isNull(attendanceMonthReopenings.closedAt)),
    )
    .for('update');
  return row;
}

/** Stamps a reopening as closed. `closedBy` null: it ended on its own at `closes_at`. */
export async function markReopeningClosed(
  tx: DbTransaction,
  id: string,
  values: { closedAt: Date; closedBy: string | null },
): Promise<void> {
  await tx
    .update(attendanceMonthReopenings)
    .set(values)
    .where(eq(attendanceMonthReopenings.id, id));
}

/**
 * Inserts a reopening, or nothing when the month already has one nobody closed (the partial
 * unique index), so two reopenings at once never both succeed.
 */
export async function insertReopening(
  tx: DbTransaction,
  values: { month: string; reason: string; reopenedBy: string; reopenedAt: Date; closesAt: Date },
): Promise<ReopeningRow | undefined> {
  const [row] = await tx
    .insert(attendanceMonthReopenings)
    .values(values)
    .onConflictDoNothing()
    .returning();
  return row;
}

/**
 * "Fechar mês": an UPDATE of the active reopening's row (not closed, `closes_at` ahead), so it
 * waits for the writes that share-lock it and commits only after them (M6-D12). Answers the
 * closed row, or undefined when the month has no active reopening.
 */
export async function closeActiveReopening(
  tx: DbTransaction,
  month: string,
  values: { now: Date; closedBy: string },
): Promise<ReopeningRow | undefined> {
  const [row] = await tx
    .update(attendanceMonthReopenings)
    .set({ closedAt: values.now, closedBy: values.closedBy })
    .where(
      and(
        eq(attendanceMonthReopenings.month, month),
        isNull(attendanceMonthReopenings.closedAt),
        gt(attendanceMonthReopenings.closesAt, values.now),
      ),
    )
    .returning();
  return row;
}

// The change list (M6-D10, D12), from the audit log

/** The audited writes a change list shows. Opening a roll call changes no number: not listed. */
export const CHANGE_ACTIONS = [
  'attendance.update',
  'attendance.athlete_add',
  'attendance.athlete_remove',
  'attendance_justification.submit',
  'attendance_justification.decide',
] as const;
export type ChangeAction = (typeof CHANGE_ACTIONS)[number];

/** One audit row of the change list, with the values it is shown with (never a reason or note). */
export interface ChangeRow {
  action: ChangeAction;
  createdAt: Date;
  authorId: string | null;
  authorName: string | null;
  athleteId: string;
  athleteName: string;
  /** The roll call's day, for `attendance.*`. */
  sessionDate: string | null;
  fromDate: string | null;
  toDate: string | null;
  statusBefore: string | null;
  statusAfter: string | null;
  /** `attendance.*`: the reopening the write went through. */
  reopeningId: string | null;
  /** `attendance_justification.*`: the reopenings the write went through. */
  reopeningIds: string[] | null;
}

const authorUser = alias(users, 'author_user');
const authorPerson = alias(people, 'author_person');
const athletePerson = alias(people, 'athlete_person');

const after = (field: string) => sql`${auditLogs.changes} -> ${field} ->> 'after'`;
const textArray = (values: readonly string[]) =>
  sql`array[${sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  )}]::text[]`;

/**
 * Audit rows of the change list matching `where`, oldest first. The athlete is the row's key field
 * `athleteId`; athletes whose person was deleted are left out (M6-D25). Only statuses, dates and
 * ids are read from `changes`: the reason and note are stored redacted and never selected.
 */
async function changeRows(db: DbExecutor, where: SQL): Promise<ChangeRow[]> {
  const rows = await db
    .select({
      action: auditLogs.action,
      createdAt: auditLogs.createdAt,
      authorId: auditLogs.actorUserId,
      authorName: authorPerson.fullName,
      athleteId: athletes.id,
      athleteName: athletePerson.fullName,
      sessionDate: attendanceSessions.date,
      fromDate: sql<string | null>`${after('fromDate')}`,
      toDate: sql<string | null>`${after('toDate')}`,
      statusBefore: sql<string | null>`${auditLogs.changes} -> 'status' ->> 'before'`,
      statusAfter: sql<string | null>`${after('status')}`,
      reopeningId: sql<string | null>`${after('reopeningId')}`,
      reopeningIds: sql<string[] | null>`${auditLogs.changes} -> 'reopeningIds' -> 'after'`,
    })
    .from(auditLogs)
    .innerJoin(athletes, sql`${athletes.id}::text = ${after('athleteId')}`)
    .innerJoin(athletePerson, eq(athletePerson.id, athletes.personId))
    .leftJoin(authorUser, eq(authorUser.id, auditLogs.actorUserId))
    .leftJoin(authorPerson, eq(authorPerson.id, authorUser.personId))
    .leftJoin(
      attendanceSessions,
      and(
        eq(auditLogs.entity, 'attendance_session'),
        eq(attendanceSessions.id, auditLogs.entityId),
      ),
    )
    .where(
      and(inArray(auditLogs.action, [...CHANGE_ACTIONS]), isNull(athletePerson.deletedAt), where),
    )
    .orderBy(asc(auditLogs.id));
  return rows as ChangeRow[];
}

/** Every write made through these reopenings (M6-D10: each carries the reopening id). */
export async function reopeningChanges(
  db: DbExecutor,
  reopeningIds: readonly string[],
): Promise<ChangeRow[]> {
  if (reopeningIds.length === 0) return [];
  return changeRows(
    db,
    sql`(${after('reopeningId')} = any(${textArray(reopeningIds)})
      or jsonb_exists_any(${auditLogs.changes} -> 'reopeningIds' -> 'after', ${textArray(reopeningIds)}))`,
  );
}

/**
 * Decisions of a justification made while `month` (`YYYY-MM`) was closed and not reopened
 * (M6-D11, D12): the decide audit lists the months that were closed in `closedMonths`.
 */
export async function decidedAfterCloseChanges(
  db: DbExecutor,
  month: string,
): Promise<ChangeRow[]> {
  return changeRows(
    db,
    sql`${auditLogs.action} = 'attendance_justification.decide'
      and jsonb_exists(${auditLogs.changes} -> 'closedMonths' -> 'after', ${month})`,
  );
}

import type { AttendanceStatus, DatePeriod } from '@escolinha/shared';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  athletes,
  attendanceMonthReopenings,
  attendanceRecords,
  attendanceSessions,
  people,
  users,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type SessionRow = typeof attendanceSessions.$inferSelect;
export type RecordRow = typeof attendanceRecords.$inferSelect;
type AthleteStatus = (typeof athletes.$inferSelect)['status'];

// Sessions

export async function findSessionByAssignment(
  db: DbExecutor,
  assignmentId: string,
): Promise<SessionRow | undefined> {
  const [row] = await db
    .select()
    .from(attendanceSessions)
    .where(eq(attendanceSessions.assignmentId, assignmentId));
  return row;
}

/**
 * Locks the session row (`for no key update`) until the transaction ends. Every roll call write
 * takes it first, so the writes of one session run one after the other: last-write-wins compares
 * against committed marks only, and the record locks that follow are never taken in two orders.
 * Records still insert (their foreign key takes a key-share lock, which does not conflict).
 */
export async function lockSession(tx: DbTransaction, id: string): Promise<SessionRow | undefined> {
  const [row] = await tx
    .select()
    .from(attendanceSessions)
    .where(eq(attendanceSessions.id, id))
    .for('no key update');
  return row;
}

/** Inserts the session, or nothing when the assignment has one already (unique assignment). */
export async function insertSession(
  tx: DbTransaction,
  values: { assignmentId: string; date: string; openedBy: string; openedAt: Date },
): Promise<SessionRow | undefined> {
  const [row] = await tx
    .insert(attendanceSessions)
    .values(values)
    .onConflictDoNothing({ target: attendanceSessions.assignmentId })
    .returning();
  return row;
}

export async function sessionOpener(
  db: DbExecutor,
  id: string,
): Promise<{ session: SessionRow; openerName: string } | undefined> {
  const [row] = await db
    .select({ session: attendanceSessions, openerName: people.fullName })
    .from(attendanceSessions)
    .innerJoin(users, eq(users.id, attendanceSessions.openedBy))
    .innerJoin(people, eq(people.id, users.personId))
    .where(eq(attendanceSessions.id, id));
  return row;
}

// Month reopenings (M6-D12)

export interface OpenReopening {
  id: string;
  month: string;
  closesAt: Date;
  closedAt: Date | null;
}

/**
 * The reopening of `month` (its first day, `YYYY-MM-01`) nobody closed yet, which may already be
 * past its `closes_at`. Share-locked until the transaction ends: "Fechar mês" (DEV-192) updates
 * the row, so it waits for writes in progress, and a write that starts after it waits for its
 * commit and then reads `closed_at`.
 */
export async function shareLockOpenReopening(
  tx: DbTransaction,
  month: string,
): Promise<OpenReopening | undefined> {
  const [row] = await tx
    .select({
      id: attendanceMonthReopenings.id,
      month: attendanceMonthReopenings.month,
      closesAt: attendanceMonthReopenings.closesAt,
      closedAt: attendanceMonthReopenings.closedAt,
    })
    .from(attendanceMonthReopenings)
    .where(
      and(eq(attendanceMonthReopenings.month, month), isNull(attendanceMonthReopenings.closedAt)),
    )
    .for('share');
  return row;
}

// Records

export async function insertRecords(
  tx: DbTransaction,
  rows: (typeof attendanceRecords.$inferInsert)[],
): Promise<void> {
  if (rows.length === 0) return;
  await tx.insert(attendanceRecords).values(rows);
}

/** A record as a write judges it: plus whether the athlete's person was deleted (M6-D25). */
export interface RecordState {
  athleteId: string;
  status: AttendanceStatus | null;
  markedAt: Date | null;
  markedBy: string | null;
  removedAt: Date | null;
  removedReason: string | null;
  personDeleted: boolean;
}

/**
 * The records of `athleteIds` in the session, locked for update in athlete order. Callers hold
 * the session lock already, so this order is the only one ever used.
 */
export async function lockRecords(
  tx: DbTransaction,
  sessionId: string,
  athleteIds: readonly string[],
): Promise<RecordState[]> {
  if (athleteIds.length === 0) return [];
  return tx
    .select({
      athleteId: attendanceRecords.athleteId,
      status: attendanceRecords.status,
      markedAt: attendanceRecords.markedAt,
      markedBy: attendanceRecords.markedBy,
      removedAt: attendanceRecords.removedAt,
      removedReason: attendanceRecords.removedReason,
      personDeleted: sql<boolean>`${people.deletedAt} is not null`,
    })
    .from(attendanceRecords)
    .innerJoin(athletes, eq(athletes.id, attendanceRecords.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(
      and(
        eq(attendanceRecords.sessionId, sessionId),
        inArray(attendanceRecords.athleteId, [...athleteIds]),
      ),
    )
    .orderBy(asc(attendanceRecords.athleteId))
    .for('update', { of: attendanceRecords });
}

const recordKey = (sessionId: string, athleteId: string) =>
  and(eq(attendanceRecords.sessionId, sessionId), eq(attendanceRecords.athleteId, athleteId));

export async function updateMark(
  tx: DbTransaction,
  sessionId: string,
  athleteId: string,
  mark: { status: AttendanceStatus | null; markedAt: Date; markedBy: string; note?: null },
): Promise<void> {
  await tx.update(attendanceRecords).set(mark).where(recordKey(sessionId, athleteId));
}

/** Undoes a removal and marks the athlete present again, with no note (M6-D9). */
export async function restoreRecord(
  tx: DbTransaction,
  sessionId: string,
  athleteId: string,
  mark: { markedAt: Date; markedBy: string },
): Promise<void> {
  await tx
    .update(attendanceRecords)
    .set({
      status: 'present',
      note: null,
      ...mark,
      removedAt: null,
      removedBy: null,
      removedReason: null,
    })
    .where(recordKey(sessionId, athleteId));
}

export async function removeRecord(
  tx: DbTransaction,
  sessionId: string,
  athleteId: string,
  removal: { removedAt: Date; removedBy: string; removedReason: string },
): Promise<void> {
  await tx.update(attendanceRecords).set(removal).where(recordKey(sessionId, athleteId));
}

/** The athlete with their status, share-locked; undefined when missing or the person was deleted. */
export async function shareLockLiveAthlete(
  tx: DbTransaction,
  id: string,
): Promise<{ id: string; status: AthleteStatus } | undefined> {
  const [row] = await tx
    .select({ id: athletes.id, status: athletes.status })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(eq(athletes.id, id), isNull(people.deletedAt)))
    .for('share', { of: athletes });
  return row;
}

// Reading

export interface RecordView {
  athleteId: string;
  fullName: string;
  status: AttendanceStatus | null;
  note: string | null;
  markedAt: Date | null;
  markedBy: { userId: string; fullName: string } | null;
  added: boolean;
  personalized: boolean;
  /** The athlete's accepted justifications that overlap the session's day. */
  acceptedPeriods: DatePeriod[];
  pendingJustification: boolean;
}

const markerUser = alias(users, 'marker_user');
const markerPerson = alias(people, 'marker_person');

/**
 * The listed records of a session (M6-D9, D25): not removed, person not deleted, by name. With
 * the customized badge (a `customized` exclusion from the session's assignment, read now) and the
 * athlete's accepted and pending justifications covering the session's day (M6-D15).
 */
export async function listedRecords(
  db: DbExecutor,
  session: { id: string; assignmentId: string; date: string },
  athleteId?: string,
): Promise<RecordView[]> {
  const conditions = [
    eq(attendanceRecords.sessionId, session.id),
    isNull(attendanceRecords.removedAt),
    isNull(people.deletedAt),
  ];
  if (athleteId !== undefined) conditions.push(eq(attendanceRecords.athleteId, athleteId));
  const rows = await db
    .select({
      athleteId: attendanceRecords.athleteId,
      fullName: people.fullName,
      status: attendanceRecords.status,
      note: attendanceRecords.note,
      markedAt: attendanceRecords.markedAt,
      markedById: attendanceRecords.markedBy,
      markedByName: markerPerson.fullName,
      added: attendanceRecords.added,
      personalized: sql<boolean>`exists (
        select 1 from training_assignment_exclusions x
        where x.assignment_id = ${session.assignmentId}
          and x.athlete_id = ${attendanceRecords.athleteId}
          and x.reason = 'customized'
      )`,
      acceptedPeriods: sql<DatePeriod[]>`coalesce((
        select json_agg(json_build_object('fromDate', j.from_date, 'toDate', j.to_date))
        from attendance_justifications j
        where j.athlete_id = ${attendanceRecords.athleteId}
          and j.status = 'accepted'
          and j.from_date <= ${session.date}::date
          and j.to_date >= ${session.date}::date
      ), '[]'::json)`,
      pendingJustification: sql<boolean>`exists (
        select 1 from attendance_justifications j
        where j.athlete_id = ${attendanceRecords.athleteId}
          and j.status = 'pending'
          and j.from_date <= ${session.date}::date
          and j.to_date >= ${session.date}::date
      )`,
    })
    .from(attendanceRecords)
    .innerJoin(athletes, eq(athletes.id, attendanceRecords.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .leftJoin(markerUser, eq(markerUser.id, attendanceRecords.markedBy))
    .leftJoin(markerPerson, eq(markerPerson.id, markerUser.personId))
    .where(and(...conditions))
    .orderBy(asc(people.fullName), asc(attendanceRecords.athleteId));
  return rows.map(({ markedById, markedByName, ...row }) => ({
    ...row,
    markedBy: markedById === null ? null : { userId: markedById, fullName: markedByName ?? '' },
  }));
}

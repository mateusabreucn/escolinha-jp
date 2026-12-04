import type { JustificationStatus } from '@escolinha/shared';
import { and, asc, desc, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  athletes,
  attendanceJustifications,
  attendanceMonthReopenings,
  files,
  people,
  users,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type JustificationRow = typeof attendanceJustifications.$inferSelect;

/**
 * Locks the justification (`for update`) until the transaction ends: a decision and a cancel of
 * the same one run one after the other, each on the committed status.
 */
export async function lockJustification(
  tx: DbTransaction,
  id: string,
): Promise<JustificationRow | undefined> {
  const [row] = await tx
    .select()
    .from(attendanceJustifications)
    .where(eq(attendanceJustifications.id, id))
    .for('update');
  return row;
}

export async function findJustification(
  db: DbExecutor,
  id: string,
): Promise<JustificationRow | undefined> {
  const [row] = await db
    .select()
    .from(attendanceJustifications)
    .where(eq(attendanceJustifications.id, id));
  return row;
}

export async function insertJustification(
  tx: DbTransaction,
  values: typeof attendanceJustifications.$inferInsert,
): Promise<string> {
  const [row] = await tx
    .insert(attendanceJustifications)
    .values(values)
    .returning({ id: attendanceJustifications.id });
  if (!row) throw new Error('justification insert returned nothing');
  return row.id;
}

export async function updateJustification(
  tx: DbTransaction,
  id: string,
  values: Pick<
    typeof attendanceJustifications.$inferInsert,
    'status' | 'decidedBy' | 'decidedAt' | 'decisionNote'
  >,
): Promise<void> {
  await tx.update(attendanceJustifications).set(values).where(eq(attendanceJustifications.id, id));
}

// Reading

/** A justification as the routes show it: names of the athlete, submitter and decider, the file. */
export interface JustificationView {
  row: JustificationRow;
  athleteName: string;
  submitterName: string;
  deciderName: string | null;
  file: { originalName: string; mimeType: string; sizeBytes: number } | null;
}

const athletePerson = alias(people, 'athlete_person');
const submitterUser = alias(users, 'submitter_user');
const submitterPerson = alias(people, 'submitter_person');
const deciderUser = alias(users, 'decider_user');
const deciderPerson = alias(people, 'decider_person');

/**
 * Justifications matching `filter`, of athletes whose person is not deleted (M6-D25). `newest`
 * orders by submission time, newest first; otherwise oldest first (a queue).
 */
export async function justificationViews(
  db: DbExecutor,
  filter: { id: string } | { athleteId: string } | { status: JustificationStatus },
  order: 'newest' | 'oldest',
): Promise<JustificationView[]> {
  const conditions: SQL[] = [isNull(athletePerson.deletedAt)];
  if ('id' in filter) conditions.push(eq(attendanceJustifications.id, filter.id));
  if ('athleteId' in filter) {
    conditions.push(eq(attendanceJustifications.athleteId, filter.athleteId));
  }
  if ('status' in filter) conditions.push(eq(attendanceJustifications.status, filter.status));
  const direction = order === 'newest' ? desc : asc;
  const rows = await db
    .select({
      row: attendanceJustifications,
      athleteName: athletePerson.fullName,
      submitterName: submitterPerson.fullName,
      deciderName: deciderPerson.fullName,
      fileName: files.originalName,
      fileMime: files.mimeType,
      fileSize: files.sizeBytes,
    })
    .from(attendanceJustifications)
    .innerJoin(athletes, eq(athletes.id, attendanceJustifications.athleteId))
    .innerJoin(athletePerson, eq(athletePerson.id, athletes.personId))
    .innerJoin(submitterUser, eq(submitterUser.id, attendanceJustifications.submittedBy))
    .innerJoin(submitterPerson, eq(submitterPerson.id, submitterUser.personId))
    .leftJoin(deciderUser, eq(deciderUser.id, attendanceJustifications.decidedBy))
    .leftJoin(deciderPerson, eq(deciderPerson.id, deciderUser.personId))
    .leftJoin(files, eq(files.id, attendanceJustifications.fileId))
    .where(and(...conditions))
    .orderBy(
      direction(attendanceJustifications.submittedAt),
      direction(attendanceJustifications.id),
    );
  return rows.map(({ fileName, fileMime, fileSize, ...view }) => ({
    ...view,
    file:
      fileName === null || fileMime === null || fileSize === null
        ? null
        : { originalName: fileName, mimeType: fileMime, sizeBytes: fileSize },
  }));
}

/**
 * The reopenings nobody closed of these months (first days, `YYYY-MM-01`), for display flags
 * only: a write takes its own share lock (`shareLockOpenReopening`).
 */
export async function openReopenings(
  db: DbExecutor,
  months: readonly string[],
): Promise<{ month: string; closesAt: Date; closedAt: Date | null }[]> {
  if (months.length === 0) return [];
  return db
    .select({
      month: attendanceMonthReopenings.month,
      closesAt: attendanceMonthReopenings.closesAt,
      closedAt: attendanceMonthReopenings.closedAt,
    })
    .from(attendanceMonthReopenings)
    .where(
      and(
        inArray(attendanceMonthReopenings.month, [...months]),
        isNull(attendanceMonthReopenings.closedAt),
      ),
    );
}

/** The athlete's id when it exists and its person was not deleted (M6-D25). */
export async function findLiveAthlete(db: DbExecutor, id: string): Promise<string | undefined> {
  const [row] = await db
    .select({ id: athletes.id })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(eq(athletes.id, id), isNull(people.deletedAt)));
  return row?.id;
}

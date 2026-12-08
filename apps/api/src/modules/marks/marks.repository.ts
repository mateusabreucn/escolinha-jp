import { and, eq, isNull } from 'drizzle-orm';
import {
  athletes,
  disciplines,
  people,
  personalMarks,
  trainingMarkReviews,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type PersonalMarkRow = typeof personalMarks.$inferSelect;
export type NewPersonalMarkRow = typeof personalMarks.$inferInsert;
export type ReviewRow = typeof trainingMarkReviews.$inferSelect;

export interface ReviewKey {
  feedbackId: string;
  itemId: string;
  setNumber: number;
}

/** The athlete's id when it exists and its person was not deleted (M6-D25). */
export async function visibleAthleteId(db: DbExecutor, id: string): Promise<string | undefined> {
  const [row] = await db
    .select({ id: athletes.id })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(eq(athletes.id, id), isNull(people.deletedAt)));
  return row?.id;
}

/**
 * The discipline, locked `FOR SHARE` (last of the locks, as in competition results), so a change
 * of its measurement or wind field in flight is waited for before the mark is read.
 */
export async function lockMarkDiscipline(tx: DbTransaction, id: string) {
  const [row] = await tx
    .select({
      id: disciplines.id,
      name: disciplines.name,
      active: disciplines.active,
      measurement: disciplines.measurement,
      windMeasured: disciplines.windMeasured,
    })
    .from(disciplines)
    .where(eq(disciplines.id, id))
    .for('share');
  return row;
}

export type MarkDiscipline = NonNullable<Awaited<ReturnType<typeof lockMarkDiscipline>>>;

// Personal marks (M7-D19)

export async function findPersonalMark(
  db: DbExecutor,
  id: string,
): Promise<PersonalMarkRow | undefined> {
  const [row] = await db.select().from(personalMarks).where(eq(personalMarks.id, id));
  return row;
}

/** The mark, locked `FOR UPDATE` before its discipline, so the author check reads it as it is. */
export async function lockPersonalMark(
  tx: DbTransaction,
  id: string,
): Promise<PersonalMarkRow | undefined> {
  const [row] = await tx.select().from(personalMarks).where(eq(personalMarks.id, id)).for('update');
  return row;
}

export async function insertPersonalMark(
  tx: DbTransaction,
  values: NewPersonalMarkRow,
): Promise<PersonalMarkRow> {
  const [row] = await tx.insert(personalMarks).values(values).returning();
  if (!row) throw new Error('personal mark insert returned nothing');
  return row;
}

export async function updatePersonalMark(
  tx: DbTransaction,
  id: string,
  values: Partial<NewPersonalMarkRow>,
): Promise<PersonalMarkRow> {
  const [row] = await tx
    .update(personalMarks)
    .set(values)
    .where(eq(personalMarks.id, id))
    .returning();
  if (!row) throw new Error('personal mark update returned nothing');
  return row;
}

export async function deletePersonalMark(tx: DbTransaction, id: string): Promise<void> {
  await tx.delete(personalMarks).where(eq(personalMarks.id, id));
}

// Training mark reviews (M7-D22)

const reviewWhere = (key: ReviewKey) =>
  and(
    eq(trainingMarkReviews.feedbackId, key.feedbackId),
    eq(trainingMarkReviews.itemId, key.itemId),
    eq(trainingMarkReviews.setNumber, key.setNumber),
  );

/** The review of the repetition; the caller holds the answer's lock. */
export async function findReview(
  tx: DbTransaction,
  key: ReviewKey,
): Promise<ReviewRow | undefined> {
  const [row] = await tx.select().from(trainingMarkReviews).where(reviewWhere(key));
  return row;
}

export type ReviewValues = Pick<
  ReviewRow,
  | 'action'
  | 'originalValue'
  | 'correctedText'
  | 'correctedValue'
  | 'reason'
  | 'reviewedBy'
  | 'reviewedAt'
>;

/** Creates or replaces the review of the repetition. */
export async function upsertReview(
  tx: DbTransaction,
  key: ReviewKey,
  values: ReviewValues,
): Promise<ReviewRow> {
  const [row] = await tx
    .insert(trainingMarkReviews)
    .values({ ...key, ...values })
    .onConflictDoUpdate({
      target: [
        trainingMarkReviews.feedbackId,
        trainingMarkReviews.itemId,
        trainingMarkReviews.setNumber,
      ],
      set: values,
    })
    .returning();
  if (!row) throw new Error('training mark review upsert returned nothing');
  return row;
}

export async function deleteReview(tx: DbTransaction, key: ReviewKey): Promise<void> {
  await tx.delete(trainingMarkReviews).where(reviewWhere(key));
}

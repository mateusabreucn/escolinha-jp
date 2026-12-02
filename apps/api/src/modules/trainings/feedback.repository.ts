import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  athletes,
  people,
  trainingAssignments,
  trainingFeedbackComments,
  trainingFeedbacks,
  trainingItemResults,
  trainings,
  users,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import type { FeedbackRow, ResultRow } from './assignments.repository.js';

export type CommentRow = typeof trainingFeedbackComments.$inferSelect;

// Locks taken by an answer write (M5-D6, D8)

/**
 * The assignment, share-locked until the transaction ends. An edit, delete, exclusion or
 * customize (each locks the row for update, then looks for answers) waits for the answer to
 * commit, and the answer waits for them: the "no answer yet" check they make holds at commit,
 * even for an answer with no results.
 */
export async function shareLockAssignment(
  tx: DbTransaction,
  id: string,
): Promise<{ id: string; trainingId: string; date: string } | undefined> {
  const [row] = await tx
    .select({
      id: trainingAssignments.id,
      trainingId: trainingAssignments.trainingId,
      date: trainingAssignments.date,
    })
    .from(trainingAssignments)
    .where(eq(trainingAssignments.id, id))
    .for('share');
  return row;
}

/**
 * The training, share-locked until the transaction ends. A content replace (locks the row for
 * update, then looks for answers) waits for the answer to commit, and the answer waits for a
 * replace in progress, then checks its results against the new items.
 */
export async function shareLockTraining(tx: DbTransaction, id: string): Promise<void> {
  await tx.select({ id: trainings.id }).from(trainings).where(eq(trainings.id, id)).for('share');
}

/**
 * The athlete's answer, locked for update until the transaction ends: two writers of the same
 * answer (the athlete and a guardian) replace it one after the other, results included.
 */
export async function lockFeedback(
  tx: DbTransaction,
  assignmentId: string,
  athleteId: string,
): Promise<FeedbackRow | undefined> {
  const [row] = await tx
    .select()
    .from(trainingFeedbacks)
    .where(
      and(
        eq(trainingFeedbacks.assignmentId, assignmentId),
        eq(trainingFeedbacks.athleteId, athleteId),
      ),
    )
    .for('update');
  return row;
}

// Answers

export interface FeedbackValues {
  completed: boolean;
  rpe: number | null;
  mood: FeedbackRow['mood'];
  hasPain: boolean | null;
  painLocation: string | null;
  comment: string | null;
  submittedBy: string;
}

export interface ResultValues {
  itemId: string;
  setNumber: number;
  resultText: string;
  resultValue: string;
}

/**
 * Inserts the answer unless one already exists for the assignment and athlete (a concurrent
 * first answer); answers the new row, or undefined when another transaction got there first.
 */
export async function insertFeedback(
  tx: DbTransaction,
  values: FeedbackValues & { assignmentId: string; athleteId: string },
): Promise<FeedbackRow | undefined> {
  const [row] = await tx.insert(trainingFeedbacks).values(values).onConflictDoNothing().returning();
  return row;
}

export async function updateFeedback(
  tx: DbTransaction,
  id: string,
  values: FeedbackValues,
): Promise<FeedbackRow> {
  const [row] = await tx
    .update(trainingFeedbacks)
    .set(values)
    .where(eq(trainingFeedbacks.id, id))
    .returning();
  if (!row) throw new Error('feedback update returned nothing');
  return row;
}

/** Replaces every result of the answer with `results`. */
export async function replaceResults(
  tx: DbTransaction,
  feedbackId: string,
  results: readonly ResultValues[],
): Promise<ResultRow[]> {
  await tx.delete(trainingItemResults).where(eq(trainingItemResults.feedbackId, feedbackId));
  if (results.length === 0) return [];
  return tx
    .insert(trainingItemResults)
    .values(results.map((result) => ({ ...result, feedbackId })))
    .returning();
}

export async function resultsOf(
  db: DbExecutor,
  feedbackIds: readonly string[],
): Promise<ResultRow[]> {
  if (feedbackIds.length === 0) return [];
  return db
    .select()
    .from(trainingItemResults)
    .where(inArray(trainingItemResults.feedbackId, [...feedbackIds]))
    .orderBy(asc(trainingItemResults.itemId), asc(trainingItemResults.setNumber));
}

export async function findFeedback(
  db: DbExecutor,
  assignmentId: string,
  athleteId: string,
): Promise<FeedbackRow | undefined> {
  const [row] = await db
    .select()
    .from(trainingFeedbacks)
    .where(
      and(
        eq(trainingFeedbacks.assignmentId, assignmentId),
        eq(trainingFeedbacks.athleteId, athleteId),
      ),
    );
  return row;
}

/** Every answer to the assignment with the athlete's name, by name. */
export async function feedbacksOfAssignment(
  db: DbExecutor,
  assignmentId: string,
): Promise<{ feedback: FeedbackRow; fullName: string }[]> {
  return db
    .select({ feedback: trainingFeedbacks, fullName: people.fullName })
    .from(trainingFeedbacks)
    .innerJoin(athletes, eq(athletes.id, trainingFeedbacks.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(eq(trainingFeedbacks.assignmentId, assignmentId))
    .orderBy(asc(people.fullName), asc(trainingFeedbacks.athleteId));
}

// Comments

export interface CommentRecord {
  row: CommentRow;
  authorName: string;
}

/** The thread, oldest first, with each author's name. */
export async function commentsOf(db: DbExecutor, feedbackId: string): Promise<CommentRecord[]> {
  const rows = await db
    .select({ row: trainingFeedbackComments, authorName: people.fullName })
    .from(trainingFeedbackComments)
    .innerJoin(users, eq(users.id, trainingFeedbackComments.authorUserId))
    .innerJoin(people, eq(people.id, users.personId))
    .where(eq(trainingFeedbackComments.feedbackId, feedbackId))
    .orderBy(asc(trainingFeedbackComments.createdAt), asc(trainingFeedbackComments.id));
  return rows;
}

export async function insertComment(
  tx: DbTransaction,
  values: { feedbackId: string; authorUserId: string; body: string },
): Promise<CommentRow> {
  const [row] = await tx.insert(trainingFeedbackComments).values(values).returning();
  if (!row) throw new Error('comment insert returned nothing');
  return row;
}

// Read markers and unread counts (M5-D22)

/**
 * The user has read the thread up to its newest comment, or up to now
 * when it is empty. Database time on both sides, so the comparison never mixes clocks; never
 * moves back.
 */
export async function markThreadRead(
  db: DbExecutor,
  userId: string,
  feedbackId: string,
): Promise<void> {
  await db.execute(sql`
    insert into feedback_comment_reads (user_id, feedback_id, last_read_at)
    values (
      ${userId}, ${feedbackId},
      coalesce(
        (select max(created_at) from training_feedback_comments where feedback_id = ${feedbackId}),
        now()
      )
    )
    on conflict (user_id, feedback_id) do update
      set last_read_at = greatest(feedback_comment_reads.last_read_at, excluded.last_read_at)
  `);
}

/**
 * Per assignment, the comments the user has not read: written by someone else,
 * newer than the user's marker on that answer. Only the answers of `athleteId` when given.
 */
export async function unreadByAssignment(
  db: DbExecutor,
  userId: string,
  assignmentIds: readonly string[],
  athleteId?: string,
): Promise<Map<string, number>> {
  if (assignmentIds.length === 0) return new Map();
  const rows = await db.execute<{ assignment_id: string; n: number }>(sql`
    select f.assignment_id, count(*)::int as n
    from training_feedbacks f
    join training_feedback_comments c on c.feedback_id = f.id
    left join feedback_comment_reads r on r.feedback_id = f.id and r.user_id = ${userId}
    where f.assignment_id in (${sql.join(
      assignmentIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    )})
      ${athleteId === undefined ? sql`` : sql`and f.athlete_id = ${athleteId}`}
      and c.author_user_id <> ${userId}
      and (r.last_read_at is null or c.created_at > r.last_read_at)
    group by f.assignment_id
  `);
  return new Map(rows.map((row) => [row.assignment_id, row.n]));
}

/** Per answer of the assignment, the comments the user has not read (as above). */
export async function unreadByFeedback(
  db: DbExecutor,
  userId: string,
  assignmentId: string,
): Promise<Map<string, number>> {
  const rows = await db.execute<{ feedback_id: string; n: number }>(sql`
    select f.id as feedback_id, count(*)::int as n
    from training_feedbacks f
    join training_feedback_comments c on c.feedback_id = f.id
    left join feedback_comment_reads r on r.feedback_id = f.id and r.user_id = ${userId}
    where f.assignment_id = ${assignmentId}
      and c.author_user_id <> ${userId}
      and (r.last_read_at is null or c.created_at > r.last_read_at)
    group by f.id
  `);
  return new Map(rows.map((row) => [row.feedback_id, row.n]));
}

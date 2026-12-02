import type { CommentAuthorRole } from '@escolinha/shared';
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import {
  athletes,
  people,
  trainingAssignments,
  trainingFeedbackComments,
  trainingFeedbacks,
  trainingItemResults,
  trainings,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import type { FeedbackRow, ResultRow } from './assignments.repository.js';

export type CommentRow = typeof trainingFeedbackComments.$inferSelect;

// Locks taken by an answer write (M5-D6, D8, D23)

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
 * The athlete's answer, locked for update until the transaction ends. A comment being posted
 * share-locks it first, so the "no staff comment yet" check holds until the answer commits.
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

/** The answer, share-locked while a comment is posted under it (see `lockFeedback`). */
export async function shareLockFeedback(tx: DbTransaction, id: string): Promise<void> {
  await tx
    .select({ id: trainingFeedbacks.id })
    .from(trainingFeedbacks)
    .where(eq(trainingFeedbacks.id, id))
    .for('share');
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

export async function findFeedbackById(
  db: DbExecutor,
  id: string,
): Promise<FeedbackRow | undefined> {
  const [row] = await db.select().from(trainingFeedbacks).where(eq(trainingFeedbacks.id, id));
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

// Who wrote a comment (M5-D12, D23)

/**
 * A comment's author seen from the athlete it is about: the athlete's own user, a user whose
 * person is a linked guardian, else staff (management or admin by stored role, else coach).
 * Family wins: a coach who is the athlete's guardian writes as family.
 */
const authorRoleSql = (athleteId: SQL, userId: SQL) => sql<CommentAuthorRole>`
  case
    when exists (
      select 1 from athletes a join users u on u.person_id = a.person_id
      where a.id = ${athleteId} and u.id = ${userId}
    ) then 'athlete'
    when exists (
      select 1 from athlete_guardians g join users u on u.person_id = g.guardian_person_id
      where g.athlete_id = ${athleteId} and u.id = ${userId}
    ) then 'guardian'
    when exists (
      select 1 from user_roles r
      where r.user_id = ${userId} and r.role in ('management', 'admin')
    ) then 'management'
    else 'coach'
  end
`;

/**
 * Whether a coach or management commented under the answer: from then on it is read only
 * (M5-D23). A deleted comment still counts, as the coach read the answer it replied to.
 */
export async function hasStaffComment(
  db: DbExecutor,
  feedbackId: string,
  athleteId: string,
): Promise<boolean> {
  const rows = await db.execute<{ found: number }>(sql`
    select 1 as found
    from training_feedback_comments c
    where c.feedback_id = ${feedbackId}
      and ${authorRoleSql(sql`${athleteId}::uuid`, sql`c.author_user_id`)} in ('coach', 'management')
    limit 1
  `);
  return rows.length > 0;
}

// Comments

export interface CommentRecord {
  row: CommentRow;
  authorName: string;
  authorRole: CommentAuthorRole;
}

/** The thread, oldest first, with each author's name and role. */
export async function commentsOf(
  db: DbExecutor,
  feedbackId: string,
  athleteId: string,
): Promise<CommentRecord[]> {
  const rows = await db.execute<{
    id: string;
    author_name: string;
    author_role: CommentAuthorRole;
  }>(sql`
    select c.id, p.full_name as author_name,
      ${authorRoleSql(sql`${athleteId}::uuid`, sql`c.author_user_id`)} as author_role
    from training_feedback_comments c
    join users u on u.id = c.author_user_id
    join people p on p.id = u.person_id
    where c.feedback_id = ${feedbackId}
  `);
  if (rows.length === 0) return [];
  const comments = await db
    .select()
    .from(trainingFeedbackComments)
    .where(eq(trainingFeedbackComments.feedbackId, feedbackId))
    .orderBy(asc(trainingFeedbackComments.createdAt), asc(trainingFeedbackComments.id));
  const authors = new Map(rows.map((row) => [row.id, row]));
  return comments.map((row) => {
    const author = authors.get(row.id);
    return {
      row,
      authorName: author?.author_name ?? '',
      authorRole: author?.author_role ?? 'coach',
    };
  });
}

export async function insertComment(
  tx: DbTransaction,
  values: { feedbackId: string; authorUserId: string; body: string },
): Promise<CommentRow> {
  const [row] = await tx.insert(trainingFeedbackComments).values(values).returning();
  if (!row) throw new Error('comment insert returned nothing');
  return row;
}

export async function findComment(db: DbExecutor, id: string): Promise<CommentRow | undefined> {
  const [row] = await db
    .select()
    .from(trainingFeedbackComments)
    .where(eq(trainingFeedbackComments.id, id));
  return row;
}

/** Locks the comment for update and answers it, so two deletes never both audit. */
export async function lockComment(tx: DbTransaction, id: string): Promise<CommentRow | undefined> {
  const [row] = await tx
    .select()
    .from(trainingFeedbackComments)
    .where(eq(trainingFeedbackComments.id, id))
    .for('update');
  return row;
}

/** Soft delete: the body stays in the database, the API stops showing it (M5-D23). */
export async function softDeleteComment(
  tx: DbTransaction,
  id: string,
  deletedBy: string,
): Promise<void> {
  await tx
    .update(trainingFeedbackComments)
    .set({ deletedAt: sql`now()`, deletedBy })
    .where(eq(trainingFeedbackComments.id, id));
}

// Read markers and unread counts (M5-D22)

/**
 * The user has read the thread up to its newest comment (deleted ones included), or up to now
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
 * Per assignment, the comments the user has not read: not deleted, written by someone else,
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
      and c.deleted_at is null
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
      and c.deleted_at is null
      and c.author_user_id <> ${userId}
      and (r.last_read_at is null or c.created_at > r.last_read_at)
    group by f.id
  `);
  return new Map(rows.map((row) => [row.feedback_id, row.n]));
}

/** Which of the answers are read only (a staff comment under them, M5-D23). */
export async function lockedFeedbackIds(
  db: DbExecutor,
  feedbacks: readonly { id: string; athleteId: string }[],
): Promise<Set<string>> {
  if (feedbacks.length === 0) return new Set();
  const rows = await db.execute<{ feedback_id: string }>(sql`
    select distinct c.feedback_id
    from training_feedback_comments c
    join training_feedbacks f on f.id = c.feedback_id
    where c.feedback_id in (${sql.join(
      feedbacks.map((feedback) => sql`${feedback.id}::uuid`),
      sql`, `,
    )})
      and ${authorRoleSql(sql`f.athlete_id`, sql`c.author_user_id`)} in ('coach', 'management')
  `);
  return new Set(rows.map((row) => row.feedback_id));
}

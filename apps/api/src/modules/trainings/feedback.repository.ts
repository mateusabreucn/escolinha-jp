import { and, asc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  athletes,
  people,
  trainingAssignments,
  trainingBlocks,
  trainingFeedbackComments,
  trainingFeedbacks,
  trainingItemResults,
  trainingItems,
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

// One repetition of an answer, for a staff review of its mark (M7-D22)

export interface RepetitionRow {
  athleteId: string;
  recordsResult: boolean;
  resultMeasurement: (typeof trainingItems.$inferSelect)['resultMeasurement'];
  sets: number | null;
  /** The stored value of the repetition, null when the athlete left it empty. */
  resultValue: string | null;
}

/**
 * The answer's athlete, the item (when it belongs to the answered training) and the repetition's
 * stored value. With `lock`, the answer is locked `FOR UPDATE` first: an answer replacement (which
 * locks it the same way) and other reviews of it wait, so the value read holds until commit.
 */
export async function repetitionOf(
  db: DbExecutor,
  key: { feedbackId: string; itemId: string; setNumber: number },
  lock?: DbTransaction,
): Promise<RepetitionRow | undefined> {
  if (lock) {
    await lock
      .select({ id: trainingFeedbacks.id })
      .from(trainingFeedbacks)
      .where(eq(trainingFeedbacks.id, key.feedbackId))
      .for('update');
  }
  const [row] = await (lock ?? db)
    .select({
      athleteId: trainingFeedbacks.athleteId,
      recordsResult: trainingItems.recordsResult,
      resultMeasurement: trainingItems.resultMeasurement,
      sets: trainingItems.sets,
      resultValue: trainingItemResults.resultValue,
    })
    .from(trainingFeedbacks)
    .innerJoin(trainingAssignments, eq(trainingAssignments.id, trainingFeedbacks.assignmentId))
    .innerJoin(trainingBlocks, eq(trainingBlocks.trainingId, trainingAssignments.trainingId))
    .innerJoin(
      trainingItems,
      and(eq(trainingItems.blockId, trainingBlocks.id), eq(trainingItems.id, key.itemId)),
    )
    .leftJoin(
      trainingItemResults,
      and(
        eq(trainingItemResults.feedbackId, trainingFeedbacks.id),
        eq(trainingItemResults.itemId, trainingItems.id),
        eq(trainingItemResults.setNumber, key.setNumber),
      ),
    )
    .where(eq(trainingFeedbacks.id, key.feedbackId));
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

/**
 * The answer a comment write hangs from, locked `FOR NO KEY UPDATE` until the transaction ends
 * (DEV-172). Every comment write (post, edit, delete) takes it first, so the writes on one thread
 * run one after the other: an edit sees a staff reply that committed while it waited, and an edit
 * racing a delete sees the delete. The mode does not conflict with the `FOR KEY SHARE` a comment
 * insert takes through its foreign key. Nothing here locks the answer's content (DEV-171).
 */
export async function lockThread(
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
    .for('no key update');
  return row;
}

/**
 * Among `athleteIds`, the ones who can log in now: a user for the athlete's person, `active` and
 * not deleted, as the session check requires. An invited user who never accepted, a deactivated
 * one, a deleted one, or no user at all: no (DEV-172).
 */
export async function athletesWithActiveLogin(
  db: DbExecutor,
  athleteIds: readonly string[],
): Promise<Set<string>> {
  if (athleteIds.length === 0) return new Set();
  const rows = await db
    .select({ athleteId: athletes.id })
    .from(users)
    .innerJoin(athletes, eq(athletes.personId, users.personId))
    .where(
      and(
        inArray(athletes.id, [...athleteIds]),
        eq(users.status, 'active'),
        isNull(users.deletedAt),
      ),
    );
  return new Set(rows.map((row) => row.athleteId));
}

/** Whether this athlete can log in now (as above). */
export async function athleteHasActiveLogin(db: DbExecutor, athleteId: string): Promise<boolean> {
  return (await athletesWithActiveLogin(db, [athleteId])).has(athleteId);
}

export interface CommentRecord {
  row: CommentRow;
  authorName: string;
  /**
   * A later comment in the thread (oldest-first order: created_at, then id) whose author is staff
   * on positive evidence: holds `admin`, `management` or `coach` now, or has a `coaches` row (kept
   * for an ex-coach, M5-D4). An author who is the athlete or a linked guardian of the athlete
   * writes as family and never counts, even with a staff role; nor does anyone without staff
   * evidence, such as an unlinked guardian. Deleted replies still count (DEV-172).
   */
  staffRepliedAfter: boolean;
}

const c = alias(trainingFeedbackComments, 'c');

/** A comment by a staff author (as above) after the outer comment `c` of the same thread. */
const staffRepliedAfter = sql<boolean>`exists (
  select 1
  from training_feedback_comments s
  join users su on su.id = s.author_user_id
  join training_feedbacks sf on sf.id = s.feedback_id
  join athletes sa on sa.id = sf.athlete_id
  where s.feedback_id = ${c.feedbackId}
    and (s.created_at, s.id) > (${c.createdAt}, ${c.id})
    and (
      exists (
        select 1 from user_roles r
        where r.user_id = s.author_user_id and r.role in ('admin', 'management', 'coach')
      )
      or exists (select 1 from coaches co where co.user_id = s.author_user_id)
    )
    and su.person_id <> sa.person_id
    and not exists (
      select 1 from athlete_guardians g
      where g.athlete_id = sa.id and g.guardian_person_id = su.person_id
    )
)`;

/** The thread, oldest first, with each author's name and whether staff replied after it. */
export async function commentsOf(db: DbExecutor, feedbackId: string): Promise<CommentRecord[]> {
  return db
    .select({ row: c, authorName: people.fullName, staffRepliedAfter })
    .from(c)
    .innerJoin(users, eq(users.id, c.authorUserId))
    .innerJoin(people, eq(people.id, users.personId))
    .where(eq(c.feedbackId, feedbackId))
    .orderBy(asc(c.createdAt), asc(c.id));
}

export async function insertComment(
  tx: DbTransaction,
  values: { feedbackId: string; authorUserId: string; body: string },
): Promise<CommentRow> {
  const [row] = await tx.insert(trainingFeedbackComments).values(values).returning();
  if (!row) throw new Error('comment insert returned nothing');
  return row;
}

/** A new body; `edited_at` is the database time. */
export async function updateCommentBody(
  tx: DbTransaction,
  id: string,
  body: string,
): Promise<void> {
  await tx
    .update(trainingFeedbackComments)
    .set({ body, editedAt: sql`now()` })
    .where(eq(trainingFeedbackComments.id, id));
}

/**
 * Soft delete: marks the row and blanks its body, so the text survives only in the audit row
 * written in the same transaction (DEV-172).
 */
export async function softDeleteComment(
  tx: DbTransaction,
  id: string,
  deletedBy: string,
): Promise<void> {
  await tx
    .update(trainingFeedbackComments)
    .set({ body: '', deletedAt: sql`now()`, deletedBy })
    .where(eq(trainingFeedbackComments.id, id));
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
 * A comment `c` the user has not read, given the user's marker `r` on its answer (left joined):
 * written by someone else, not deleted, and newer than the marker (an edit keeps `created_at`, so
 * it never makes a comment unread again; DEV-172). The one rule of every unread count, the
 * conversation's included (DEV-351).
 */
export const unreadCommentSql = (userId: string): SQL => sql`(
  c.author_user_id <> ${userId}
  and c.deleted_at is null
  and (r.last_read_at is null or c.created_at > r.last_read_at)
)`;

/**
 * Per assignment, the comments the user has not read (as above). Only the answers of `athleteId`
 * when given.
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
      and ${unreadCommentSql(userId)}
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
      and ${unreadCommentSql(userId)}
    group by f.id
  `);
  return new Map(rows.map((row) => [row.feedback_id, row.n]));
}

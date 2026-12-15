import { isDeepStrictEqual } from 'node:util';
import {
  can,
  parseMark,
  type Actor,
  type CommentBody,
  type CommentRef,
  type FeedbackBody,
  type FeedbackRef,
  type FeedbackTargetRef,
  type ThreadRef,
} from '@escolinha/shared';
import type { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import { athletesReachedBy, findAthlete, type FeedbackRow } from './assignments.repository.js';
import type { feedbackSchema } from './assignments.schemas.js';
import { assignmentNotFound, loadAssignment, managedAssignment } from './assignments.service.js';
import {
  athleteHasActiveLogin,
  commentsOf,
  feedbacksOfAssignment,
  findFeedback,
  insertComment,
  insertFeedback,
  lockFeedback,
  lockThread,
  markThreadRead,
  replaceResults,
  repetitionOf,
  resultsOf,
  shareLockAssignment,
  shareLockTraining,
  softDeleteComment,
  unreadByFeedback,
  updateCommentBody,
  updateFeedback,
  type CommentRecord,
  type FeedbackValues,
  type ResultValues,
} from './feedback.repository.js';
import type {
  assignmentFeedbackListSchema,
  feedbackCommentSchema,
  feedbackCommentThreadSchema,
} from './feedback.schemas.js';
import { commentView, feedbackView } from './feedback.views.js';
import { contentOf } from './trainings.repository.js';
import { todayOf } from './trainings.service.js';

// Feedback (M5 spec §5, M5-D7, D12, D13, D14, D22, D23, DEV-172). Pain location, the answer's
// comment and comment bodies are health-adjacent: no error message or log line here ever carries
// them (M5-D14). The one exception: a comment edit or delete keeps the previous text in its audit
// row (DEV-172). Nothing locks the answer after a comment; changing an existing answer is recorded
// in the audit log with the values before and after (DEV-171 decision D1, DEV-317).

export interface FeedbackDeps {
  db: Db;
  /** The clock for "today" in Rio Verde: the answer opens on the assignment's date (M5-D13). */
  now: () => Date;
}

const feedbackNotFound = () => notFound('feedback_not_found', 'Resposta não encontrada.');
const familyOnly = () =>
  forbidden(
    'feedback_family_only',
    'Só o(a) atleta ou um responsável pode responder a este treino.',
  );
const feedbackNotOpen = () =>
  new HttpError(
    409,
    'feedback_not_open',
    'A resposta a este treino abre no dia do treino. Volte nessa data para responder.',
  );

const MARK_EXAMPLES = {
  time: '12"5 ou 1:05,3',
  distance: '5,20',
  height: '1,45',
} as const;

const invalidMark = (
  exercise: string,
  setNumber: number,
  measurement: keyof typeof MARK_EXAMPLES,
) =>
  new HttpError(
    400,
    'invalid_mark',
    `Marca inválida em "${exercise}", repetição ${setNumber}. Escreva, por exemplo, ${MARK_EXAMPLES[measurement]}.`,
  );
const invalidResult = (message: string) => new HttpError(400, 'invalid_result', message);

// Repetitions under review (M7-D22)

/** One recorded repetition of an answer, as a staff review of its mark needs it. */
export interface ReviewableRepetition {
  athleteId: string;
  measurement: 'time' | 'distance' | 'height';
  /** The stored value (ms or mm), null when the athlete left the repetition empty. */
  value: number | null;
}

/**
 * The repetition `setNumber` of `itemId` in the answer `feedbackId`, or undefined when the answer
 * does not exist, the item is not in the answered training or records nothing, or the item has no
 * such repetition. With `lock`, the answer is locked `FOR UPDATE` first (see `repetitionOf`).
 * Reviews never write the answer: they only read it here.
 */
export async function reviewableRepetition(
  db: DbExecutor,
  key: { feedbackId: string; itemId: string; setNumber: number },
  lock?: DbTransaction,
): Promise<ReviewableRepetition | undefined> {
  const row = await repetitionOf(db, key, lock);
  if (!row?.recordsResult || row.resultMeasurement === null) return undefined;
  if (row.resultMeasurement === 'points' || key.setNumber > (row.sets ?? 1)) return undefined;
  return {
    athleteId: row.athleteId,
    measurement: row.resultMeasurement,
    value: row.resultValue === null ? null : Number(row.resultValue),
  };
}

// Answers

interface ItemRule {
  exercise: string;
  sets: number;
  measurement: keyof typeof MARK_EXAMPLES | null;
}

/**
 * The results as rows to store (M5-D7): only items of the training that record a result, one per
 * repetition from 1 to the item's sets (1 when empty), each mark read by `parseMark`. The first
 * bad result answers 400, naming the item and the repetition, never the typed text.
 */
function resultValues(
  items: ReadonlyMap<string, ItemRule>,
  results: FeedbackBody['results'],
): ResultValues[] {
  return results.map((result) => {
    const item = items.get(result.itemId);
    if (!item) throw invalidResult('Um dos resultados não pertence a este treino.');
    if (item.measurement === null) {
      throw invalidResult(`"${item.exercise}" não registra resultado.`);
    }
    if (result.setNumber > item.sets) {
      throw invalidResult(`"${item.exercise}" não tem a repetição ${result.setNumber}.`);
    }
    const mark = parseMark(result.text, item.measurement);
    if (!mark.ok) throw invalidMark(item.exercise, result.setNumber, item.measurement);
    return {
      itemId: result.itemId,
      setNumber: result.setNumber,
      resultText: mark.text,
      resultValue: String(mark.value),
    };
  });
}

async function itemRules(tx: DbTransaction, trainingId: string): Promise<Map<string, ItemRule>> {
  const blocks = await contentOf(tx, trainingId);
  const rules = new Map<string, ItemRule>();
  for (const item of blocks.flatMap((block) => block.items)) {
    const measurement =
      item.recordsResult && item.resultMeasurement !== null && item.resultMeasurement !== 'points'
        ? item.resultMeasurement
        : null;
    rules.set(item.id, { exercise: item.exercise, sets: item.sets ?? 1, measurement });
  }
  return rules;
}

/** Fields of an answer whose values never reach the audit log, only their names (M5-D14). */
const SENSITIVE_ANSWER_FIELDS = ['painLocation', 'comment'] as const;

/**
 * An answer as the audit log sees it (DEV-317): its own fields and its results, one entry per
 * repetition ordered by item and repetition, so the same answer always gives the same snapshot.
 */
function answerSnapshot(
  values: Omit<FeedbackValues, 'submittedBy'>,
  results: readonly { itemId: string; setNumber: number; resultText: string | null }[],
) {
  return {
    completed: values.completed,
    rpe: values.rpe,
    mood: values.mood,
    hasPain: values.hasPain,
    painLocation: values.painLocation,
    comment: values.comment,
    results: results
      .map((result) => ({
        itemId: result.itemId,
        setNumber: result.setNumber,
        text: result.resultText,
      }))
      .sort((a, b) => a.itemId.localeCompare(b.itemId) || a.setNumber - b.setNumber),
  };
}

function valuesOf(actor: Actor, body: FeedbackBody): FeedbackValues {
  const hasPain = body.hasPain ?? null;
  return {
    completed: body.completed,
    rpe: body.rpe ?? null,
    mood: body.mood ?? null,
    hasPain,
    painLocation: hasPain === true ? (body.painLocation ?? null) : null,
    comment: body.comment ?? null,
    submittedBy: actor.userId,
  };
}

/**
 * `PUT /assignments/:id/feedback/:athleteId` (M5-D13): the athlete or a linked guardian creates
 * or replaces the answer and its results in one transaction, at any time from the assignment's
 * date on, comments or not (never locked, DEV-171 decision D1). Replacing an answer with
 * different values writes one `feedback.update` audit row, in the same transaction, with the
 * values before and after, results included; pain location and comment are recorded by name
 * only. A first answer and the same answer sent again write no audit row (DEV-317).
 *
 * Locks, in this order: the assignment and the training `FOR SHARE` (an assignment edit, delete,
 * exclusion or customize, and a content replace, lock them `FOR UPDATE` and then look for
 * answers, so neither side slips in between the other's check and write, results or not); then
 * the answer `FOR UPDATE`, so two writers of the same answer replace it one after the other.
 *
 * Refusals: the assignment, the athlete, or the athlete not reached (M5-D9) → 404; the
 * assignment's managers, who read but never write the answer → 403; before the date → 409
 * `feedback_not_open`; bad results → 400.
 */
export async function submitFeedback(
  deps: FeedbackDeps,
  actor: Actor,
  assignmentId: string,
  athleteId: string,
  body: FeedbackBody,
  meta: CommentWriteMeta,
): Promise<z.input<typeof feedbackSchema>> {
  const today = todayOf(deps);
  return deps.db.transaction(async (tx) => {
    const assignment = await shareLockAssignment(tx, assignmentId);
    const loaded = assignment && (await loadAssignment(tx, assignmentId));
    if (!assignment || !loaded) throw assignmentNotFound();
    const athlete = await findAthlete(tx, athleteId);
    if (!athlete) throw assignmentNotFound();
    const target: FeedbackTargetRef = { athleteId: athlete.id, assignment: loaded.ref };
    if (!can(actor, 'feedback.submit', target)) {
      if (can(actor, 'feedback.read', target)) throw familyOnly();
      throw assignmentNotFound();
    }
    const reached = await athletesReachedBy(tx, assignmentId, today);
    if (!reached.some((entry) => entry.athleteId === athlete.id)) throw assignmentNotFound();
    if (today < assignment.date) throw feedbackNotOpen();

    await shareLockTraining(tx, assignment.trainingId);
    const results = resultValues(await itemRules(tx, assignment.trainingId), body.results);
    const values = valuesOf(actor, body);

    let previous = await lockFeedback(tx, assignmentId, athlete.id);
    if (!previous) {
      const created = await insertFeedback(tx, { ...values, assignmentId, athleteId: athlete.id });
      if (created) {
        const stored = await replaceResults(tx, created.id, results);
        return feedbackView(created, stored);
      }
      // Another first answer committed meanwhile: wait for it, then replace it.
      previous = await lockFeedback(tx, assignmentId, athlete.id);
      if (!previous) throw new Error('feedback vanished after a conflicting insert');
    }

    const before = answerSnapshot(previous, await resultsOf(tx, [previous.id]));
    const row = await updateFeedback(tx, previous.id, values);
    const stored = await replaceResults(tx, row.id, results);
    const after = answerSnapshot(values, results);
    if (!isDeepStrictEqual(before, after)) {
      await recordAudit(tx, {
        actor,
        action: 'feedback.update',
        entity: 'feedback',
        entityId: row.id,
        before,
        after,
        ip: meta.ip,
        sensitiveFields: SENSITIVE_ANSWER_FIELDS,
      });
    }
    return feedbackView(row, stored);
  });
}

/** `GET /assignments/:id/feedback`: every answer, for the assignment's managers (M5-D14). */
export async function listAssignmentFeedback(
  deps: FeedbackDeps,
  actor: Actor,
  assignmentId: string,
): Promise<z.input<typeof assignmentFeedbackListSchema>> {
  const loaded = await managedAssignment(deps.db, actor, assignmentId);
  const answers = (await feedbacksOfAssignment(deps.db, assignmentId)).filter((answer) =>
    can(actor, 'feedback.read', { athleteId: answer.feedback.athleteId, assignment: loaded.ref }),
  );
  const feedbacks = answers.map((answer) => answer.feedback);
  const [results, unread] = await Promise.all([
    resultsOf(
      deps.db,
      feedbacks.map((feedback) => feedback.id),
    ),
    unreadByFeedback(deps.db, actor.userId, assignmentId),
  ]);
  return answers.map(({ feedback, fullName }) => ({
    athleteId: feedback.athleteId,
    fullName,
    feedback: feedbackView(feedback, results),
    unreadComments: unread.get(feedback.id) ?? 0,
  }));
}

// Comments (M5-D12, DEV-172)

const commentNotFound = () => notFound('comment_not_found', 'Comentário não encontrado.');
const commentReadOnly = () =>
  forbidden(
    'comment_read_only',
    'Como o(a) atleta já tem acesso ao painel, só ele(a) comenta. Você pode acompanhar a conversa.',
  );
const commentNotAuthor = () =>
  forbidden('comment_not_author', 'Só quem escreveu o comentário pode alterá-lo.');
const commentLocked = () =>
  new HttpError(
    409,
    'comment_locked',
    'A equipe já respondeu depois deste comentário. Ele não pode mais ser alterado.',
  );
const commentDeleted = () => new HttpError(409, 'comment_deleted', 'Este comentário foi excluído.');

/** Request metadata the audit row needs. */
export interface CommentWriteMeta {
  ip: string | null;
}

/**
 * The answer a thread hangs from, for its participants (M5-D12): the athlete, linked guardians,
 * the assignment's managers. No answer yet, or anyone else → 404 (the thread does not exist for
 * them). A write locks the answer for its thread first (`lockThread`), then loads the rest, so
 * what it checks is what holds at commit.
 */
async function thread(
  db: DbExecutor,
  actor: Actor,
  assignmentId: string,
  athleteId: string,
  lock?: DbTransaction,
): Promise<{ feedback: FeedbackRow; ref: ThreadRef }> {
  const feedback = lock
    ? await lockThread(lock, assignmentId, athleteId)
    : await findFeedback(db, assignmentId, athleteId);
  const loaded = feedback && (await loadAssignment(db, assignmentId));
  if (!loaded || !feedback) throw feedbackNotFound();
  const read: FeedbackRef = {
    athleteId: feedback.athleteId,
    assignment: loaded.ref,
    feedbackId: feedback.id,
  };
  if (!can(actor, 'feedbackComments.read', read)) throw feedbackNotFound();
  const athleteHasLogin = await athleteHasActiveLogin(db, feedback.athleteId);
  return { feedback, ref: { ...read, athleteHasActiveLogin: athleteHasLogin } };
}

const commentRefOf = (ref: ThreadRef, record: CommentRecord): CommentRef => ({
  ...ref,
  comment: {
    authorUserId: record.row.authorUserId,
    deleted: record.row.deletedAt !== null,
    staffRepliedAfter: record.staffRepliedAfter,
  },
});

/** The caller's flags on one comment: the same `can()` calls the writes make. */
function flagsOf(actor: Actor, ref: ThreadRef, record: CommentRecord) {
  const comment = commentRefOf(ref, record);
  return {
    canEdit: can(actor, 'feedbackComments.edit', comment),
    canDelete: can(actor, 'feedbackComments.delete', comment),
  };
}

/** Why `action` was refused on a comment the caller can read: 409 or 403, never the text. */
function refusalOf(actor: Actor, comment: CommentRef): HttpError {
  if (comment.comment.deleted) return commentDeleted();
  if (comment.comment.authorUserId !== actor.userId) return commentNotAuthor();
  if (!can(actor, 'feedbackComments.post', comment)) return commentReadOnly();
  return commentLocked();
}

/**
 * `GET …/feedback/:athleteId/comments`: the thread, oldest first, with what the caller may do.
 * Marks it read for the actor first, so a comment arriving meanwhile is shown and still counted
 * as unread, never missed.
 */
export async function listComments(
  deps: FeedbackDeps,
  actor: Actor,
  assignmentId: string,
  athleteId: string,
): Promise<z.input<typeof feedbackCommentThreadSchema>> {
  const { feedback, ref } = await thread(deps.db, actor, assignmentId, athleteId);
  await markThreadRead(deps.db, actor.userId, feedback.id);
  const comments = await commentsOf(deps.db, feedback.id);
  return {
    canPost: can(actor, 'feedbackComments.post', ref),
    comments: comments.map((record) => commentView(record, flagsOf(actor, ref, record))),
  };
}

/**
 * `POST …/feedback/:athleteId/comments` (M5-D12, DEV-172): plain text, 1 to 2000 characters. A
 * guardian who reads the thread but may not post (the athlete has an active login) → 403
 * `comment_read_only`. Not audited (M5-D18).
 */
export async function postComment(
  deps: FeedbackDeps,
  actor: Actor,
  assignmentId: string,
  athleteId: string,
  body: CommentBody,
): Promise<z.input<typeof feedbackCommentSchema>> {
  return deps.db.transaction(async (tx) => {
    const { feedback, ref } = await thread(tx, actor, assignmentId, athleteId, tx);
    if (!can(actor, 'feedbackComments.post', ref)) throw commentReadOnly();
    const row = await insertComment(tx, {
      feedbackId: feedback.id,
      authorUserId: actor.userId,
      body: body.body,
    });
    const created = (await commentsOf(tx, feedback.id)).find((record) => record.row.id === row.id);
    if (!created) throw new Error('comment insert not visible in its own transaction');
    return commentView(created, flagsOf(actor, ref, created));
  });
}

/** The locked thread and one of its comments; another thread's comment → 404. */
async function commentForWrite(
  tx: DbTransaction,
  actor: Actor,
  assignmentId: string,
  athleteId: string,
  commentId: string,
): Promise<{ ref: ThreadRef; record: CommentRecord; comment: CommentRef }> {
  const { feedback, ref } = await thread(tx, actor, assignmentId, athleteId, tx);
  const record = (await commentsOf(tx, feedback.id)).find((entry) => entry.row.id === commentId);
  if (!record) throw commentNotFound();
  return { ref, record, comment: commentRefOf(ref, record) };
}

/**
 * `PATCH …/comments/:commentId` (DEV-172): the author changes the text while they may post; the
 * athlete or a guardian only until a coach, management or admin comment follows (409
 * `comment_locked`). A deleted comment → 409 `comment_deleted`; someone else's → 403
 * `comment_not_author`. Audited (`feedback_comment.update`) with the previous and the new text, in
 * the same transaction: comment text appears in the audit log and nowhere else (M5-D14
 * exception).
 */
export async function editComment(
  deps: FeedbackDeps,
  actor: Actor,
  assignmentId: string,
  athleteId: string,
  commentId: string,
  body: CommentBody,
  meta: CommentWriteMeta,
): Promise<z.input<typeof feedbackCommentSchema>> {
  return deps.db.transaction(async (tx) => {
    const { ref, record, comment } = await commentForWrite(
      tx,
      actor,
      assignmentId,
      athleteId,
      commentId,
    );
    if (!can(actor, 'feedbackComments.edit', comment)) throw refusalOf(actor, comment);
    if (record.row.body !== body.body) {
      await updateCommentBody(tx, commentId, body.body);
      await recordAudit(tx, {
        actor,
        action: 'feedback_comment.update',
        entity: 'feedback_comment',
        entityId: commentId,
        before: { body: record.row.body },
        after: { body: body.body },
        ip: meta.ip,
      });
    }
    const edited = (await commentsOf(tx, record.row.feedbackId)).find(
      (entry) => entry.row.id === commentId,
    );
    if (!edited) throw new Error('comment vanished during its own edit');
    return commentView(edited, flagsOf(actor, ref, edited));
  });
}

/**
 * `DELETE …/comments/:commentId` (DEV-172): the author, under the edit rule, or admin and
 * management on any comment at any time. The row stays, marked deleted, its body blanked; the
 * previous text goes to the audit row (`feedback_comment.delete`) in the same transaction.
 */
export async function deleteComment(
  deps: FeedbackDeps,
  actor: Actor,
  assignmentId: string,
  athleteId: string,
  commentId: string,
  meta: CommentWriteMeta,
): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const { record, comment } = await commentForWrite(
      tx,
      actor,
      assignmentId,
      athleteId,
      commentId,
    );
    if (!can(actor, 'feedbackComments.delete', comment)) throw refusalOf(actor, comment);
    await softDeleteComment(tx, commentId, actor.userId);
    await recordAudit(tx, {
      actor,
      action: 'feedback_comment.delete',
      entity: 'feedback_comment',
      entityId: commentId,
      before: { body: record.row.body },
      after: { body: null },
      ip: meta.ip,
    });
  });
}

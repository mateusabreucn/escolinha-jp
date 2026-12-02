import {
  can,
  parseMark,
  type Actor,
  type CommentBody,
  type FeedbackBody,
  type FeedbackRef,
  type FeedbackTargetRef,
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
  commentsOf,
  feedbacksOfAssignment,
  findComment,
  findFeedback,
  findFeedbackById,
  hasStaffComment,
  insertComment,
  insertFeedback,
  lockComment,
  lockedFeedbackIds,
  lockFeedback,
  markThreadRead,
  replaceResults,
  resultsOf,
  shareLockAssignment,
  shareLockFeedback,
  shareLockTraining,
  softDeleteComment,
  unreadByFeedback,
  updateFeedback,
  type FeedbackValues,
  type ResultValues,
} from './feedback.repository.js';
import type {
  assignmentFeedbackListSchema,
  feedbackCommentListSchema,
  feedbackCommentSchema,
} from './feedback.schemas.js';
import { commentView, feedbackView } from './feedback.views.js';
import { contentOf } from './trainings.repository.js';
import { todayOf, type RequestMeta } from './trainings.service.js';

// Feedback (M5 spec §5, M5-D7, D12, D13, D14, D22, D23). Pain location, the answer's comment
// and comment bodies are health-adjacent: no error message, log line or audit value here ever
// carries them (M5-D14).

export interface FeedbackDeps {
  db: Db;
  /** The clock for "today" in Rio Verde: the answer opens on the assignment's date (M5-D13). */
  now: () => Date;
}

const COMMENT_ENTITY = 'feedback_comment';

const feedbackNotFound = () => notFound('feedback_not_found', 'Resposta não encontrada.');
const commentNotFound = () => notFound('comment_not_found', 'Comentário não encontrado.');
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
const feedbackLocked = () =>
  new HttpError(
    409,
    'feedback_locked',
    'A resposta já foi comentada pelo(a) treinador(a) e não pode mais ser alterada. Se precisar, escreva um comentário.',
  );

const MARK_EXAMPLES = {
  time: '12"5 ou 1:05.3',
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

/** Updates the answer unless a coach or management already commented on it (M5-D23). */
async function replaceIn(
  tx: DbTransaction,
  existing: FeedbackRow,
  values: FeedbackValues,
): Promise<FeedbackRow> {
  if (await hasStaffComment(tx, existing.id, existing.athleteId)) throw feedbackLocked();
  return updateFeedback(tx, existing.id, values);
}

/**
 * `PUT /assignments/:id/feedback/:athleteId` (M5-D13): the athlete or a linked guardian creates
 * or replaces the answer and its results in one transaction.
 *
 * Locks, in this order: the assignment and the training `FOR SHARE` (an assignment edit, delete,
 * exclusion or customize, and a content replace, lock them `FOR UPDATE` and then look for
 * answers, so neither side slips in between the other's check and write, results or not); then
 * the answer `FOR UPDATE` (a comment being posted share-locks it, so the lock rule holds).
 *
 * Refusals: the assignment, the athlete, or the athlete not reached (M5-D9) → 404; the
 * assignment's managers, who read but never write the answer → 403; before the date → 409
 * `feedback_not_open`; a staff comment already posted → 409 `feedback_locked`; bad results → 400.
 */
export async function submitFeedback(
  deps: FeedbackDeps,
  actor: Actor,
  assignmentId: string,
  athleteId: string,
  body: FeedbackBody,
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

    let row = await lockFeedback(tx, assignmentId, athlete.id);
    if (row) {
      row = await replaceIn(tx, row, values);
    } else {
      const inserted = await insertFeedback(tx, { ...values, assignmentId, athleteId: athlete.id });
      if (inserted) {
        row = inserted;
      } else {
        // Another first answer committed meanwhile: replace it, under the same rules.
        const existing = await lockFeedback(tx, assignmentId, athlete.id);
        if (!existing) throw new Error('feedback vanished after a conflicting insert');
        row = await replaceIn(tx, existing, values);
      }
    }
    const stored = await replaceResults(tx, row.id, results);
    return feedbackView(row, stored, false);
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
  const [results, locked, unread] = await Promise.all([
    resultsOf(
      deps.db,
      feedbacks.map((feedback) => feedback.id),
    ),
    lockedFeedbackIds(deps.db, feedbacks),
    unreadByFeedback(deps.db, actor.userId, assignmentId),
  ]);
  return answers.map(({ feedback, fullName }) => ({
    athleteId: feedback.athleteId,
    fullName,
    feedback: feedbackView(feedback, results, locked.has(feedback.id)),
    unreadComments: unread.get(feedback.id) ?? 0,
  }));
}

// Comments

/**
 * The answer a thread hangs from, for its participants (M5-D12): the athlete, linked guardians,
 * the assignment's managers. No answer yet, or anyone else → 404 (the thread does not exist for
 * them).
 */
async function thread(
  db: DbExecutor,
  actor: Actor,
  assignmentId: string,
  athleteId: string,
  action: 'feedbackComments.read' | 'feedbackComments.post',
): Promise<{ feedback: FeedbackRow; ref: FeedbackRef }> {
  const loaded = await loadAssignment(db, assignmentId);
  const feedback = loaded && (await findFeedback(db, assignmentId, athleteId));
  if (!loaded || !feedback) throw feedbackNotFound();
  const ref: FeedbackRef = {
    athleteId: feedback.athleteId,
    assignment: loaded.ref,
    feedbackId: feedback.id,
  };
  if (!can(actor, action, ref)) throw feedbackNotFound();
  return { feedback, ref };
}

/**
 * `GET …/feedback/:athleteId/comments`: the thread, oldest first. Marks it read for the actor
 * first, so a comment arriving meanwhile is shown and still counted as unread, never missed.
 */
export async function listComments(
  deps: FeedbackDeps,
  actor: Actor,
  assignmentId: string,
  athleteId: string,
): Promise<z.input<typeof feedbackCommentListSchema>> {
  const { feedback } = await thread(
    deps.db,
    actor,
    assignmentId,
    athleteId,
    'feedbackComments.read',
  );
  await markThreadRead(deps.db, actor.userId, feedback.id);
  const comments = await commentsOf(deps.db, feedback.id, feedback.athleteId);
  return comments.map(commentView);
}

/**
 * `POST …/feedback/:athleteId/comments` (M5-D12): plain text, 1 to 2000 characters. Not audited
 * (M5-D18). Share-locks the answer, so an answer change in progress finishes first and one
 * started after waits and then sees this comment (M5-D23).
 */
export async function postComment(
  deps: FeedbackDeps,
  actor: Actor,
  assignmentId: string,
  athleteId: string,
  body: CommentBody,
): Promise<z.input<typeof feedbackCommentSchema>> {
  return deps.db.transaction(async (tx) => {
    const { feedback } = await thread(tx, actor, assignmentId, athleteId, 'feedbackComments.post');
    await shareLockFeedback(tx, feedback.id);
    const row = await insertComment(tx, {
      feedbackId: feedback.id,
      authorUserId: actor.userId,
      body: body.body,
    });
    const comments = await commentsOf(tx, feedback.id, feedback.athleteId);
    const created = comments.find((comment) => comment.row.id === row.id);
    if (!created) throw new Error('comment insert not visible in its own transaction');
    return commentView(created);
  });
}

/**
 * `DELETE /feedback-comments/:id` (M5-D23): a soft delete by the author or management. Outside
 * the thread → 404; a participant on someone else's comment → 403. Deleting twice is a no-op.
 * Audited as `feedback_comment.delete` with ids only, never the body.
 */
export async function deleteComment(
  deps: FeedbackDeps,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  const comment = await findComment(deps.db, id);
  const feedback = comment && (await findFeedbackById(deps.db, comment.feedbackId));
  const loaded = feedback && (await loadAssignment(deps.db, feedback.assignmentId));
  if (!comment || !feedback || !loaded) throw commentNotFound();
  const ref: FeedbackRef = {
    athleteId: feedback.athleteId,
    assignment: loaded.ref,
    feedbackId: feedback.id,
  };
  if (!can(actor, 'feedbackComments.read', ref)) throw commentNotFound();
  if (
    !can(actor, 'feedbackComments.delete', { authorUserId: comment.authorUserId, feedback: ref })
  ) {
    throw forbidden();
  }
  await deps.db.transaction(async (tx) => {
    const row = await lockComment(tx, id);
    if (!row || row.deletedAt !== null) return;
    await softDeleteComment(tx, id, actor.userId);
    const ids = { feedbackId: row.feedbackId, authorUserId: row.authorUserId };
    await recordAudit(tx, {
      actor,
      action: 'feedback_comment.delete',
      entity: COMMENT_ENTITY,
      entityId: id,
      before: ids,
      after: ids,
      keyFields: ['feedbackId', 'authorUserId'],
      ip: meta.ip,
    });
  });
}

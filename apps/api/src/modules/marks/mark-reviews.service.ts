import { can, parseMark, type Actor, type TrainingMarkReviewBody } from '@escolinha/shared';
import { HttpError, forbidden, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbTransaction } from '../auth/auth.repository.js';
import { reviewableRepetition, type ReviewableRepetition } from '../trainings/feedback.service.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  deleteReview,
  findReview,
  upsertReview,
  visibleAthleteId,
  type ReviewKey,
  type ReviewRow,
} from './marks.repository.js';
import type { TrainingMarkReviewView } from './marks.schemas.js';
import type { MarksDeps } from './personal-marks.service.js';

// Staff reviews of training marks (M7-D22). The answer is the family's (M5-D13): a review never
// writes `training_item_results`, whose rows an answer replacement deletes and inserts anew. It is
// keyed by the repetition (answer, item, set) and applies only while the repetition still holds
// `original_value` (`reviewedTrainingMark` in `@escolinha/shared`); once the family changes the
// value the review lapses and stays stored, so the staff screen can say so.
// Locks: the answer `FOR UPDATE`, as an answer replacement takes it, so the value checked against
// `expectedValue` is the one at commit, and two reviews of one answer run in turn.

const ENTITY = 'training_mark_review';
const KEY_FIELDS = ['athleteId', 'itemId', 'setNumber'];

const markNotFound = () => notFound('training_mark_not_found', 'Marca de treino não encontrada.');
const reviewNotFound = () =>
  notFound('training_mark_review_not_found', 'Esta marca não tem revisão.');
const markChanged = () =>
  new HttpError(
    409,
    'training_mark_changed',
    'O atleta alterou esta marca. Confira o novo valor e revise de novo.',
  );
const invalidMark = () => new HttpError(400, 'invalid_mark', 'Marca inválida para este exercício.');

/**
 * The repetition, locked, when the actor may review its athlete's marks: 404 when the answer,
 * the item or the repetition does not exist or the athlete is not theirs to see (or deleted), 403
 * for the family, who read the marks but correct them by editing the answer (M5-D23).
 */
async function reviewable(
  tx: DbTransaction,
  actor: Actor,
  key: ReviewKey,
): Promise<ReviewableRepetition> {
  const check = async (repetition: ReviewableRepetition | undefined) => {
    if (!repetition || !(await visibleAthleteId(tx, repetition.athleteId))) throw markNotFound();
    const athlete = { athleteId: repetition.athleteId };
    if (can(actor, 'trainingMarks.review', athlete)) return repetition;
    if (can(actor, 'athleteMarks.read', athlete)) throw forbidden();
    throw markNotFound();
  };
  await check(await reviewableRepetition(tx, key));
  return check(await reviewableRepetition(tx, key, tx));
}

function toView(row: ReviewRow): TrainingMarkReviewView {
  return {
    feedbackId: row.feedbackId,
    itemId: row.itemId,
    setNumber: row.setNumber,
    action: row.action,
    originalValue: Number(row.originalValue),
    correctedMark: row.correctedText,
    correctedValue: row.correctedValue === null ? null : Number(row.correctedValue),
    reason: row.reason,
    reviewedAt: row.reviewedAt.toISOString(),
  };
}

/** What the audit log records of a review: the repetition, whose it is, and every value. */
function auditSnapshot(athleteId: string, row: ReviewRow): Record<string, unknown> {
  return {
    athleteId,
    itemId: row.itemId,
    setNumber: row.setNumber,
    action: row.action,
    originalValue: Number(row.originalValue),
    correctedMark: row.correctedText,
    correctedValue: row.correctedValue === null ? null : Number(row.correctedValue),
    reason: row.reason,
  };
}

/**
 * `PUT /feedback/:feedbackId/items/:itemId/sets/:setNumber/review` (M7-D22): management, admin and
 * coaches of the athlete exclude a repetition from the records or correct its mark. 409
 * `training_mark_changed` when the repetition no longer holds `expectedValue` (or is empty); 400
 * `invalid_mark` for a correction the item cannot read. Creates or replaces the review. Audited
 * `training_mark.review` with before and after; the answer is never written.
 */
export async function reviewTrainingMark(
  deps: MarksDeps,
  actor: Actor,
  key: ReviewKey,
  body: TrainingMarkReviewBody,
  meta: RequestMeta,
): Promise<TrainingMarkReviewView> {
  const now = deps.now();
  return deps.db.transaction(async (tx) => {
    const repetition = await reviewable(tx, actor, key);
    if (repetition.value === null || repetition.value !== body.expectedValue) throw markChanged();
    let corrected: { text: string; value: string } | null = null;
    if (body.action === 'correct') {
      const parsed = parseMark(body.mark ?? '', repetition.measurement);
      if (!parsed.ok) throw invalidMark();
      corrected = { text: parsed.text, value: String(parsed.value) };
    }
    const previous = await findReview(tx, key);
    const row = await upsertReview(tx, key, {
      action: body.action,
      originalValue: String(repetition.value),
      correctedText: corrected?.text ?? null,
      correctedValue: corrected?.value ?? null,
      reason: body.reason,
      reviewedBy: actor.userId,
      reviewedAt: now,
    });
    await recordAudit(tx, {
      actor,
      action: 'training_mark.review',
      entity: ENTITY,
      entityId: key.feedbackId,
      before: previous && auditSnapshot(repetition.athleteId, previous),
      after: auditSnapshot(repetition.athleteId, row),
      keyFields: KEY_FIELDS,
      ip: meta.ip,
    });
    return toView(row);
  });
}

/**
 * `DELETE /feedback/:feedbackId/items/:itemId/sets/:setNumber/review` (M7-D22): undo, by the same
 * reviewers; 404 `training_mark_review_not_found` without one. Audited
 * `training_mark.review_remove` with what it removed.
 */
export async function removeTrainingMarkReview(
  deps: MarksDeps,
  actor: Actor,
  key: ReviewKey,
  meta: RequestMeta,
): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const repetition = await reviewable(tx, actor, key);
    const previous = await findReview(tx, key);
    if (!previous) throw reviewNotFound();
    await deleteReview(tx, key);
    await recordAudit(tx, {
      actor,
      action: 'training_mark.review_remove',
      entity: ENTITY,
      entityId: key.feedbackId,
      before: auditSnapshot(repetition.athleteId, previous),
      keyFields: KEY_FIELDS,
      ip: meta.ip,
    });
  });
}

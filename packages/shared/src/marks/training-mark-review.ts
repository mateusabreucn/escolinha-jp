import type { TrainingMarkReviewAction } from './labels.js';

/** A staff review of one training repetition, as stored (M7-D22). */
export interface TrainingMarkReviewValues {
  action: TrainingMarkReviewAction;
  /** The value the reviewer saw. */
  originalValue: number;
  /** Set exactly for `correct`. */
  correctedValue: number | null;
}

/**
 * What one repetition counts for in records, marks and charts (M7-D22): `counted` as typed with no
 * review; `excluded` (no value) or `corrected` while the repetition still holds the value the
 * review was made on; `lapsed` once the family changed it, when the new value counts as typed and
 * the staff screen shows "Marca alterada pelo atleta depois da revisão".
 */
export function reviewedTrainingMark(
  value: number,
  review: TrainingMarkReviewValues | null,
):
  | { state: 'counted' | 'lapsed' | 'corrected'; value: number }
  | { state: 'excluded'; value: null } {
  if (review === null) return { state: 'counted', value };
  if (review.originalValue !== value) return { state: 'lapsed', value };
  if (review.action === 'exclude') return { state: 'excluded', value: null };
  return { state: 'corrected', value: review.correctedValue ?? value };
}

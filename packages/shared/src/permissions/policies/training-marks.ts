import { decidesJustificationsOf } from '../attendance-access.js';
import type { AthleteRef } from '../athlete-access.js';
import { definePolicy, type Rule } from '../define-policy.js';

/** Management, admin and a coach who coaches the athlete (M5-D1); never the family. */
const review: Rule<AthleteRef> = (actor, athlete) => decidesJustificationsOf(actor, athlete);

/**
 * Staff reviews of training marks (M7 spec §4.1, M7-D22): "Não contar nos recordes", "Corrigir
 * marca" and undo. `review` takes the athlete of the answer. The answer itself stays family-only
 * (`feedback_family_only`).
 */
export const trainingMarksPolicy = definePolicy('trainingMarks', {
  review,
});

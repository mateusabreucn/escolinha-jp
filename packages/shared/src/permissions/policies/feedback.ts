import { athleteIdOf } from '../athlete-access.js';
import {
  isFamilyOf,
  isUsableAssignment,
  readsFeedback,
  type FeedbackTargetRef,
} from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';

/** The athlete themself or a linked guardian; nobody else writes the answer (M5-D13). */
const submitFeedback: Rule<FeedbackTargetRef> = (actor, target) =>
  athleteIdOf(target) !== null &&
  isUsableAssignment(target.assignment) &&
  isFamilyOf(actor, target);

const readFeedback: Rule<FeedbackTargetRef> = (actor, target) => readsFeedback(actor, target);

/**
 * An athlete's answer to an assignment. The resource is the athlete and the loaded assignment.
 * Whether the assignment reaches the athlete, and whether the form is open (from the assignment's
 * date on), are the service's checks (M5-D9, D13). Nothing locks the answer: it can be replaced
 * at any time from then on, comments or not (M5-D23; whether to lock it is DEV-171).
 *
 * - `submit`: the athlete themself and linked guardians only.
 * - `read`: the assignment's managers (M5-D8) and the athlete's family (M5-D14).
 */
export const feedbackPolicy = definePolicy('feedback', {
  submit: submitFeedback,
  read: readFeedback,
});

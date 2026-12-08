import { isFamilyOf } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';
import {
  hasFamilyParticipation,
  isEventStaff,
  isUsableEvent,
  isUsableParticipation,
  isUsableResult,
  type EventRef,
  type ParticipationRef,
  type ResultRef,
} from '../event-access.js';

/** Staff and any coach on any participation; the family on their own athlete's (M7-D18). */
const record: Rule<ParticipationRef> = (actor, participation) =>
  isUsableParticipation(participation) && (isEventStaff(actor) || isFamilyOf(actor, participation));

/** Staff and any coach on any row; the family only on rows the family entered. */
const editResult: Rule<ResultRef> = (actor, result) => {
  if (!isUsableResult(result)) return false;
  if (isEventStaff(actor)) return true;
  return result.enteredAs === 'family' && isFamilyOf(actor, result);
};

/** Staff and any coach; the family when one of their athletes takes part (their rows only). */
const readEvent: Rule<EventRef> = (actor, event) =>
  isUsableEvent(event) && (isEventStaff(actor) || hasFamilyParticipation(actor, event));

/**
 * Competition results (M7 spec §4.1, M7-D17, D18). When results open and the cancelled-event
 * 409s are the service's.
 *
 * - `record` (`ParticipationRef`): create a result. Management, admin, any coach; the athlete or
 *   a linked guardian on their own participation.
 * - `update`, `delete` (`ResultRef`): management, admin, any coach on any row; the family only on
 *   `enteredAs = family` rows (403 `result_staff_entered`).
 * - `readEvent` (`EventRef`): the event's results. Management, admin, any coach; the family
 *   through their own participations, and the service returns only those rows.
 */
export const competitionResultsPolicy = definePolicy('competitionResults', {
  record,
  update: editResult,
  delete: editResult,
  readEvent,
});

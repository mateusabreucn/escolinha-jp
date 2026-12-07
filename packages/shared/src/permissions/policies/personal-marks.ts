import { athleteIdOf, coachesAthlete, isStaff, type AthleteRef } from '../athlete-access.js';
import { isFamilyOf } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';
import { isUsablePersonalMark, type PersonalMarkRef } from '../event-access.js';
import type { Actor } from '../types.js';

/** Management, admin and a coach who coaches the athlete (M5-D1). */
const staffOrCoachOf = (actor: Actor, athleteId: string): boolean =>
  isStaff(actor) || coachesAthlete(actor, athleteId);

const create: Rule<AthleteRef> = (actor, athlete) => {
  const athleteId = athleteIdOf(athlete);
  if (athleteId === null) return false;
  return staffOrCoachOf(actor, athleteId) || isFamilyOf(actor, athlete);
};

/** Staff and coaches of the athlete on any mark; the family only on marks the family entered. */
const edit: Rule<PersonalMarkRef> = (actor, mark) => {
  if (!isUsablePersonalMark(mark)) return false;
  if (staffOrCoachOf(actor, mark.athleteId)) return true;
  return mark.enteredAs === 'family' && isFamilyOf(actor, mark);
};

/**
 * Manual personal marks (M7 spec §4.1, M7-D19).
 *
 * - `create` (`AthleteRef`): management, admin, a coach of the athlete, the athlete, linked
 *   guardians.
 * - `update`, `delete` (`PersonalMarkRef`): management, admin, a coach of the athlete on any
 *   mark; the family on `enteredAs = family` marks only (403 `mark_staff_entered`).
 *
 * The panel has no coached list, so there the coach branch answers no: the API sends flags.
 */
export const personalMarksPolicy = definePolicy('personalMarks', {
  create,
  update: edit,
  delete: edit,
});

import { isCoach, isLinkedGuardian, isSelf, isStaff } from '../athlete-access.js';
import {
  isActorUser,
  isList,
  isUsableTraining,
  type TrainingReadRef,
  type TrainingRef,
} from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';
import type { Actor } from '../types.js';

const staffOrCoach = (actor: Actor) => isStaff(actor) || isCoach(actor);

/** Staff and coaches read the whole library; family only a training that reaches them. */
const readTraining: Rule<TrainingReadRef> = (actor, training) => {
  if (!isUsableTraining(training) || !isList(training.reachedAthleteIds)) return false;
  if (staffOrCoach(actor)) return true;
  return training.reachedAthleteIds.some(
    (athleteId) => isSelf(actor, athleteId) || isLinkedGuardian(actor, athleteId),
  );
};

/** Staff, or the coach who owns it. */
const ownTraining: Rule<TrainingRef> = (actor, training) =>
  isUsableTraining(training) &&
  (isStaff(actor) || (isCoach(actor) && isActorUser(actor, training.ownerUserId)));

/** The copy's owner must be a coach (`trainings.coach_id`), so only the role counts. */
const duplicateTraining: Rule<TrainingRef> = (actor, training) =>
  isUsableTraining(training) && isCoach(actor);

/**
 * Trainings: content only; who and when lives in assignments (M5-D5, M5 spec §4.1).
 *
 * - `list`: the shared library. Staff and coaches.
 * - `read`: staff and coaches on every training; the athlete and linked guardians only when one
 *   of its assignments reaches them (M5-D9). The service passes `reachedAthleteIds`: the athletes
 *   the actor acts for that an assignment of this training reaches.
 * - `create`, `duplicate`: the `coach` role only, admin and management included (M5-D5, D11).
 * - `update`, `delete`: staff and the owner.
 * - `linkDiscipline`: an item's discipline for records, also after the content lock (M7-D21).
 *   The training's editors: staff and the owner.
 */
export const trainingsPolicy = definePolicy('trainings', {
  list: staffOrCoach,
  read: readTraining,
  create: isCoach,
  duplicate: duplicateTraining,
  update: ownTraining,
  delete: ownTraining,
  linkDiscipline: ownTraining,
});

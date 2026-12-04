import { isCoach, isStaff } from '../athlete-access.js';
import {
  coachesGroup,
  isUsableTarget,
  managesAssignment,
  type AssignmentRef,
  type AssignmentTargetRef,
} from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';
import type { Actor } from '../types.js';

/** Staff; for a group, its current coaches; for one athlete, any coach (M5-D1, D8). */
const createAssignment: Rule<AssignmentTargetRef> = (actor, target) => {
  if (!isUsableTarget(target)) return false;
  if (isStaff(actor)) return true;
  return target.kind === 'group' ? coachesGroup(actor, target.group) : isCoach(actor);
};

const manageAssignment: Rule<AssignmentRef> = (actor, assignment) =>
  managesAssignment(actor, assignment);

/** The copy needs a coach owner, so the `coach` role is required on top (M5-D10). */
const customizeAssignment: Rule<AssignmentRef> = (actor, assignment) =>
  isCoach(actor) && managesAssignment(actor, assignment);

/**
 * Assignments: one training, one target, one date (M5-D8). Every rule but `create` and
 * `readWeek` takes the loaded assignment with its target, its creator and, for a group, the
 * group's coaches. "Assignment managers": staff; the group's current coaches for a group target;
 * for an athlete target, every coach who coaches the athlete today and the coach who created it
 * (M5-D8 as amended by DEV-184). Owning the training gives nothing.
 *
 * - `create`: on the target to be (`{ kind: 'group', group }` or `{ kind: 'athlete', athleteId }`).
 * - `read`, `update`, `delete`, `exclude` (and restore): the managers.
 * - `customize`: the managers who hold the `coach` role (M5-D10).
 * - `readWeek`: staff (every assignment) and coaches (the query keeps the ones they manage).
 */
export const assignmentsPolicy = definePolicy('assignments', {
  create: createAssignment,
  read: manageAssignment,
  update: manageAssignment,
  delete: manageAssignment,
  exclude: manageAssignment,
  customize: customizeAssignment,
  readWeek: (actor: Actor) => isStaff(actor) || isCoach(actor),
});

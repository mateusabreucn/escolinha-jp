import type { Assignment } from '@escolinha/api-client';
import type { Actor, AssignmentRef, AssignmentTargetRef } from '@escolinha/shared';

/** Management and admin: every group, every assignment of a week (M5-D8, D20). */
export function seesEveryAssignment(actor: Actor): boolean {
  return actor.roles.includes('admin') || actor.roles.includes('management');
}

function targetRefOf(target: Assignment['target']): AssignmentTargetRef {
  if (target.kind === 'athlete') return { kind: 'athlete', athleteId: target.athlete.id };
  return {
    kind: 'group',
    group: { groupId: target.group.id, coaches: target.group.coaches },
  };
}

/**
 * The loaded assignment as the permission rules want it, so `can(actor, 'assignments.…', ref)`
 * answers the same as the API. Used only to hide controls.
 */
export function assignmentRefOf(
  assignment: Pick<Assignment, 'id' | 'createdBy' | 'target'>,
): AssignmentRef {
  return {
    assignmentId: assignment.id,
    createdBy: assignment.createdBy,
    target: targetRefOf(assignment.target),
  };
}

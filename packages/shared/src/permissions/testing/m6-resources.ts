// Test support for the M6 matrix tests; excluded from the build (tsconfig.build.json).
import type { AttendanceJustificationRef, AttendanceSessionRef } from '../attendance-access.js';
import type { AssignmentRef } from '../coach-access.js';
import { ACTOR_USER_ID } from './matrix-actors.js';
import {
  ASSIGNMENT_OF_COACHED_GROUP,
  ASSIGNMENT_OF_OTHER_GROUP,
  OTHERS_INDIVIDUAL_ASSIGNMENT,
  OWN_INDIVIDUAL_ASSIGNMENT,
} from './m5-resources.js';

const OTHER_USER_ID = 'user-2';

const session = (sessionId: string, assignment: AssignmentRef): AttendanceSessionRef => ({
  sessionId,
  assignment,
});

/** The roll call of a group assignment on a group the matrix actor coaches (assistant). */
export const SESSION_OF_COACHED_GROUP = session('session-1', ASSIGNMENT_OF_COACHED_GROUP);
/** The roll call of a group assignment the actor created, on a group they no longer coach. */
export const SESSION_OF_OTHER_GROUP = session('session-2', ASSIGNMENT_OF_OTHER_GROUP);
/** The roll call of an individual assignment the actor created. */
export const SESSION_OF_OWN_INDIVIDUAL = session('session-3', OWN_INDIVIDUAL_ASSIGNMENT);
/** The roll call of another coach's individual assignment for `athlete-1` (DEV-184). */
export const SESSION_OF_OTHERS_INDIVIDUAL = session('session-4', OTHERS_INDIVIDUAL_ASSIGNMENT);

/** Assignments no session action may accept: empty id, malformed or unknown target. */
export const UNUSABLE_ASSIGNMENTS = [
  { ...ASSIGNMENT_OF_COACHED_GROUP, assignmentId: '' },
  { assignmentId: 'assignment-9', createdBy: ACTOR_USER_ID, target: null },
  { assignmentId: 'assignment-9', createdBy: ACTOR_USER_ID, target: { kind: 'event' } },
  {
    assignmentId: 'assignment-9',
    createdBy: ACTOR_USER_ID,
    target: { kind: 'group', group: { groupId: '', coaches: [] } },
  },
  {
    assignmentId: 'assignment-9',
    createdBy: ACTOR_USER_ID,
    target: { kind: 'athlete', athleteId: '' },
  },
] as const;

/** A justification for `athlete-1` in the given status, submitted by the given user. */
export const justification = (
  status: AttendanceJustificationRef['status'],
  submittedBy: string = OTHER_USER_ID,
): AttendanceJustificationRef => ({
  justificationId: 'justification-1',
  athleteId: 'athlete-1',
  status,
  submittedBy,
});

/** A pending justification the matrix actor submitted. */
export const OWN_PENDING_JUSTIFICATION = justification('pending', ACTOR_USER_ID);

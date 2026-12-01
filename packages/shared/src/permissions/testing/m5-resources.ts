// Test support for the M5 matrix tests; excluded from the build (tsconfig.build.json).
import type { AssignmentRef, GroupRef } from '../coach-access.js';
import { ACTOR_USER_ID } from './matrix-actors.js';

const OTHER_USER_ID = 'user-2';

/** A group the matrix actor leads. */
export const LEAD_GROUP: GroupRef = {
  groupId: 'group-1',
  coaches: [{ userId: ACTOR_USER_ID, role: 'lead' }],
};

/** A group where the matrix actor is an assistant under another lead. */
export const ASSISTANT_GROUP: GroupRef = {
  groupId: 'group-2',
  coaches: [
    { userId: OTHER_USER_ID, role: 'lead' },
    { userId: ACTOR_USER_ID, role: 'assistant' },
  ],
};

/** A group the matrix actor does not coach. */
export const OTHER_GROUP: GroupRef = {
  groupId: 'group-3',
  coaches: [{ userId: OTHER_USER_ID, role: 'lead' }],
};

/** A group with no coach yet (M5-D3). */
export const COACHLESS_GROUP: GroupRef = { groupId: 'group-4', coaches: [] };

/** A group assignment created by someone else, on a group the actor coaches. */
export const ASSIGNMENT_OF_COACHED_GROUP: AssignmentRef = {
  assignmentId: 'assignment-1',
  createdBy: OTHER_USER_ID,
  target: { kind: 'group', group: ASSISTANT_GROUP },
};

/** A group assignment the actor created, on a group they no longer coach (M5-D8). */
export const ASSIGNMENT_OF_OTHER_GROUP: AssignmentRef = {
  assignmentId: 'assignment-2',
  createdBy: ACTOR_USER_ID,
  target: { kind: 'group', group: OTHER_GROUP },
};

/** An individual assignment the actor created. */
export const OWN_INDIVIDUAL_ASSIGNMENT: AssignmentRef = {
  assignmentId: 'assignment-3',
  createdBy: ACTOR_USER_ID,
  target: { kind: 'athlete', athleteId: 'athlete-1' },
};

/** An individual assignment another coach created. */
export const OTHERS_INDIVIDUAL_ASSIGNMENT: AssignmentRef = {
  assignmentId: 'assignment-4',
  createdBy: OTHER_USER_ID,
  target: { kind: 'athlete', athleteId: 'athlete-1' },
};

/** Resources that must deny everyone, admin included: missing, empty or malformed. */
export const GARBAGE = [undefined, null, {}, { groupId: '' }, { coaches: 'user-1' }, 42] as const;

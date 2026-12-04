import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  COACHES,
  MATRIX_ACTORS,
  matrixRows,
  STAFF,
  STAFF_AND_COACHES,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import {
  ASSIGNMENT_OF_COACHED_GROUP,
  ASSIGNMENT_OF_OTHER_GROUP,
  GARBAGE,
  LEAD_GROUP,
  OTHER_GROUP,
  OTHERS_INDIVIDUAL_ASSIGNMENT,
  OWN_INDIVIDUAL_ASSIGNMENT,
} from '../testing/m5-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

const MANAGE = [
  'assignments.read',
  'assignments.update',
  'assignments.delete',
  'assignments.exclude',
] as const;
const rules = (manage: readonly MatrixRole[], customize: readonly MatrixRole[]) => ({
  ...Object.fromEntries(MANAGE.map((action) => [action, manage])),
  'assignments.customize': customize,
});

describe('assignments policy', () => {
  it.each(matrixRows({ 'assignments.readWeek': STAFF_AND_COACHES }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  // M5-D8: a group target needs a coach of that group; any coach gives an individual training.
  it.each(matrixRows({ 'assignments.create': STAFF_AND_COACHES }))(
    '$role → $action for a group they coach: $allowed',
    ({ role, action, allowed }) => {
      const target = { kind: 'group', group: LEAD_GROUP };
      expect(check(MATRIX_ACTORS[role], action, target)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'assignments.create': STAFF }))(
    '$role → $action for a group they do not coach: $allowed',
    ({ role, action, allowed }) => {
      const target = { kind: 'group', group: OTHER_GROUP };
      expect(check(MATRIX_ACTORS[role], action, target)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'assignments.create': STAFF_AND_COACHES }))(
    '$role → $action for one athlete: $allowed',
    ({ role, action, allowed }) => {
      const target = { kind: 'athlete', athleteId: 'athlete-9' };
      expect(check(MATRIX_ACTORS[role], action, target)).toBe(allowed);
    },
  );

  it.each(matrixRows(rules(STAFF_AND_COACHES, COACHES)))(
    '$role → $action on an assignment of a group they coach: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, ASSIGNMENT_OF_COACHED_GROUP)).toBe(allowed);
    },
  );

  // Having created it gives no right once the coach is off the group: the group decides (M5-D8).
  it.each(matrixRows(rules(STAFF, [])))(
    '$role → $action on an assignment of a group they do not coach: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, ASSIGNMENT_OF_OTHER_GROUP)).toBe(allowed);
    },
  );

  it.each(matrixRows(rules(STAFF_AND_COACHES, COACHES)))(
    '$role → $action on an individual assignment they created: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OWN_INDIVIDUAL_ASSIGNMENT)).toBe(allowed);
    },
  );

  // DEV-184 (amends M5-D8): every coach who coaches the athlete today manages their individual
  // assignments, whoever created them. A coach of another athlete and an ex-coach get nothing.
  it.each(matrixRows(rules([...STAFF, 'coach of athlete'], ['coach of athlete'])))(
    "$role → $action on another coach's individual assignment: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OTHERS_INDIVIDUAL_ASSIGNMENT)).toBe(allowed);
    },
  );

  it('lets the creator keep an individual assignment of an athlete they no longer coach', () => {
    const stopped: Actor = {
      ...MATRIX_ACTORS.coach,
      derived: { ...MATRIX_ACTORS.coach.derived, coachedAthleteIds: ['athlete-2'] },
    };
    expect(can(stopped, 'assignments.update', OWN_INDIVIDUAL_ASSIGNMENT)).toBe(true);
    expect(can(stopped, 'assignments.update', OTHERS_INDIVIDUAL_ASSIGNMENT)).toBe(false);
  });

  it('never lets coaching the athlete reach a group assignment of a group the coach left', () => {
    const coachOfAthlete = MATRIX_ACTORS['coach of athlete'];
    const ofOtherGroup = { ...ASSIGNMENT_OF_OTHER_GROUP, createdBy: 'user-2' };
    for (const action of [...MANAGE, 'assignments.customize']) {
      expect(check(coachOfAthlete, action, ofOtherGroup)).toBe(false);
    }
  });

  it('does not take the athlete from the coached list of another athlete', () => {
    const forAthlete2 = {
      ...OTHERS_INDIVIDUAL_ASSIGNMENT,
      target: { kind: 'athlete', athleteId: 'athlete-2' },
    } as const;
    expect(can(MATRIX_ACTORS['coach of another athlete'], 'assignments.read', forAthlete2)).toBe(
      true,
    );
    expect(can(MATRIX_ACTORS['coach of athlete'], 'assignments.read', forAthlete2)).toBe(false);
  });

  it('lets management who also coach customize any assignment (M5-D10)', () => {
    const both: Actor = { ...MATRIX_ACTORS.management, roles: ['management', 'coach'] };
    expect(can(both, 'assignments.customize', ASSIGNMENT_OF_OTHER_GROUP)).toBe(true);
    expect(can(both, 'assignments.customize', OTHERS_INDIVIDUAL_ASSIGNMENT)).toBe(true);
  });

  it('gives an ex-coach nothing on assignments they created or groups they led', () => {
    const exCoach = MATRIX_ACTORS['ex-coach of athlete'];
    expect(can(exCoach, 'assignments.update', OWN_INDIVIDUAL_ASSIGNMENT)).toBe(false);
    expect(can(exCoach, 'assignments.read', OTHERS_INDIVIDUAL_ASSIGNMENT)).toBe(false);
    expect(can(exCoach, 'assignments.update', ASSIGNMENT_OF_COACHED_GROUP)).toBe(false);
    expect(can(exCoach, 'assignments.create', { kind: 'athlete', athleteId: 'athlete-1' })).toBe(
      false,
    );
    expect(can(exCoach, 'assignments.readWeek')).toBe(false);
  });

  it('never treats a missing creator as the actor', () => {
    const anonymous: Actor = { ...MATRIX_ACTORS.coach, userId: '' };
    const blank = { ...OTHERS_INDIVIDUAL_ASSIGNMENT, createdBy: '' };
    expect(can(anonymous, 'assignments.update', blank)).toBe(false);
    const none = { ...OTHERS_INDIVIDUAL_ASSIGNMENT, createdBy: null };
    expect(can(MATRIX_ACTORS.coach, 'assignments.update', none)).toBe(false);
  });

  it('denies every assignment-scoped action, admin included, without a usable assignment', () => {
    const admin: Actor = { ...MATRIX_ACTORS.admin, roles: ['admin', 'coach'] };
    const resources = [
      ...GARBAGE,
      { assignmentId: 'a', createdBy: null, target: { kind: 'athlete', athleteId: '' } },
      { assignmentId: 'a', createdBy: null, target: { kind: 'group', group: null } },
      { assignmentId: 'a', createdBy: null, target: { kind: 'other' } },
      { assignmentId: '', createdBy: null, target: { kind: 'group', group: LEAD_GROUP } },
    ];
    for (const resource of resources) {
      for (const action of [...MANAGE, 'assignments.customize']) {
        expect(check(admin, action, resource)).toBe(false);
      }
    }
    for (const target of [...GARBAGE, { kind: 'athlete', athleteId: '' }, { kind: 'group' }]) {
      expect(check(admin, 'assignments.create', target)).toBe(false);
    }
  });
});

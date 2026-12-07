import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import { GARBAGE } from '../testing/m5-resources.js';
import {
  COMBINED_ACTORS,
  FAMILY_MARK,
  STAFF_MARK,
  UNUSABLE_MARKS,
} from '../testing/m7-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

// M7 spec §4.1 and M7-D19, written out per cell. Denied case of the issue: a coach who does not
// coach the athlete, on marks.
const STAFF_AND_COACH_OF_ATHLETE: readonly MatrixRole[] = [
  'admin',
  'management',
  'coach of athlete',
];
const FAMILY: readonly MatrixRole[] = ['athlete self', 'guardian of'];

describe('personalMarks policy (M7 §4.1)', () => {
  it.each(matrixRows({ 'personalMarks.create': [...STAFF_AND_COACH_OF_ATHLETE, ...FAMILY] }))(
    '$role → $action for athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, { athleteId: 'athlete-1' })).toBe(allowed);
    },
  );

  it.each(
    matrixRows({
      'personalMarks.update': [...STAFF_AND_COACH_OF_ATHLETE, ...FAMILY],
      'personalMarks.delete': [...STAFF_AND_COACH_OF_ATHLETE, ...FAMILY],
    }),
  )(
    '$role → $action on a family-entered mark of athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, FAMILY_MARK)).toBe(allowed);
    },
  );

  it.each(
    matrixRows({
      'personalMarks.update': STAFF_AND_COACH_OF_ATHLETE,
      'personalMarks.delete': STAFF_AND_COACH_OF_ATHLETE,
    }),
  )(
    '$role → $action on a staff-entered mark of athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, STAFF_MARK)).toBe(allowed);
    },
  );

  it('denies every action, admin included, on an unusable reference', () => {
    for (const role of MATRIX_ROLES) {
      for (const athlete of [...GARBAGE, { athleteId: '' }]) {
        expect(check(MATRIX_ACTORS[role], 'personalMarks.create', athlete)).toBe(false);
      }
      for (const mark of UNUSABLE_MARKS) {
        expect(check(MATRIX_ACTORS[role], 'personalMarks.update', mark)).toBe(false);
        expect(check(MATRIX_ACTORS[role], 'personalMarks.delete', mark)).toBe(false);
      }
    }
  });

  it("never widens a coach's reach through a guardian link to another athlete", () => {
    const actor = COMBINED_ACTORS.coachAndGuardianOfOther;
    expect(check(actor, 'personalMarks.create', { athleteId: 'athlete-1' })).toBe(false);
    expect(check(actor, 'personalMarks.update', FAMILY_MARK)).toBe(false);
    expect(check(actor, 'personalMarks.update', STAFF_MARK)).toBe(false);
    // On the linked athlete they act as family: their own rows only, since they do not coach them.
    expect(check(actor, 'personalMarks.update', { ...FAMILY_MARK, athleteId: 'athlete-2' })).toBe(
      true,
    );
    expect(check(actor, 'personalMarks.update', { ...STAFF_MARK, athleteId: 'athlete-2' })).toBe(
      false,
    );
  });

  it('lets a coach who coaches and guards the athlete edit any of their marks', () => {
    const actor = COMBINED_ACTORS.coachAndGuardianOfAthlete;
    expect(check(actor, 'personalMarks.update', STAFF_MARK)).toBe(true);
    expect(check(actor, 'personalMarks.delete', FAMILY_MARK)).toBe(true);
  });
});

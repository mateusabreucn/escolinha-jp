import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import { GARBAGE } from '../testing/m5-resources.js';
import { COMBINED_ACTORS } from '../testing/m7-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

// M7 spec §4.1 and M7-D22: management, admin and coaches of the athlete; never the family.
const STAFF_AND_COACH_OF_ATHLETE: readonly MatrixRole[] = [
  'admin',
  'management',
  'coach of athlete',
];

describe('trainingMarks policy (M7 §4.1)', () => {
  it.each(matrixRows({ 'trainingMarks.review': STAFF_AND_COACH_OF_ATHLETE }))(
    '$role → $action on a mark of athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, { athleteId: 'athlete-1' })).toBe(allowed);
    },
  );

  it('denies review, admin included, on an unusable athlete', () => {
    for (const athlete of [...GARBAGE, { athleteId: '' }]) {
      for (const role of MATRIX_ROLES) {
        expect(check(MATRIX_ACTORS[role], 'trainingMarks.review', athlete)).toBe(false);
      }
    }
  });

  it('gives a guardian who coaches nobody no review, even on the linked athlete', () => {
    const actor = COMBINED_ACTORS.coachAndGuardianOfOther;
    expect(check(actor, 'trainingMarks.review', { athleteId: 'athlete-2' })).toBe(false);
    expect(check(actor, 'trainingMarks.review', { athleteId: 'athlete-1' })).toBe(false);
  });
});

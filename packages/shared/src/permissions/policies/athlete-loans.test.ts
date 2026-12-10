import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  STAFF_AND_FAMILY,
  TARGET_ATHLETE,
} from '../testing/matrix-actors.js';
import { GARBAGE } from '../testing/m5-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('athleteLoans policy (M8 §4.1)', () => {
  // Staff, the athlete themself and linked guardians only. Never a coach, never another family (M8-D20).
  it.each(matrixRows({ 'athleteLoans.read': STAFF_AND_FAMILY }))(
    '$role → $action of athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, TARGET_ATHLETE)).toBe(allowed);
    },
  );

  it('denies read, admin included, on an unusable athlete ref', () => {
    for (const athlete of [...GARBAGE, { athleteId: '' }]) {
      for (const role of MATRIX_ROLES) {
        expect(check(MATRIX_ACTORS[role], 'athleteLoans.read', athlete)).toBe(false);
      }
    }
  });
});

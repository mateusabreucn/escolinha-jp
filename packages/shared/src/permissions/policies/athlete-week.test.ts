import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  matrixRows,
  STAFF_FAMILY_AND_COACH,
  TARGET_ATHLETE,
} from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('athleteWeek policy', () => {
  it.each(matrixRows({ 'athleteWeek.read': STAFF_FAMILY_AND_COACH }))(
    '$role → $action on athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, TARGET_ATHLETE)).toBe(allowed);
    },
  );

  it('denies admin without a usable athlete id', () => {
    expect(check(MATRIX_ACTORS.admin, 'athleteWeek.read')).toBe(false);
    expect(check(MATRIX_ACTORS.admin, 'athleteWeek.read', { athleteId: '' })).toBe(false);
  });
});

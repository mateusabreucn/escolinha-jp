import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  matrixRows,
  STAFF_AND_FAMILY,
  STAFF_FAMILY_AND_COACH,
  TARGET_ATHLETE,
} from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('athleteHealth policy', () => {
  // M5-D1: a coach reads the health of the athletes they coach; only family and staff edit it.
  it.each(
    matrixRows({
      'athleteHealth.read': STAFF_FAMILY_AND_COACH,
      'athleteHealth.update': STAFF_AND_FAMILY,
    }),
  )('$role → $action on athlete-1: $allowed', ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action, TARGET_ATHLETE)).toBe(allowed);
  });

  it('denies health data to a coach who is a guardian of another athlete (M4-D7)', () => {
    const coachAndGuardianElsewhere: Actor = {
      ...MATRIX_ACTORS.coach,
      derived: MATRIX_ACTORS['guardian of another athlete'].derived,
    };
    expect(can(coachAndGuardianElsewhere, 'athleteHealth.read', TARGET_ATHLETE)).toBe(false);
    expect(can(coachAndGuardianElsewhere, 'athleteHealth.update', TARGET_ATHLETE)).toBe(false);
  });

  it('denies health data to an ex-coach whose coached list is stale (M5-D4)', () => {
    expect(can(MATRIX_ACTORS['ex-coach of athlete'], 'athleteHealth.read', TARGET_ATHLETE)).toBe(
      false,
    );
  });

  it('denies admin without a usable athlete id', () => {
    expect(check(MATRIX_ACTORS.admin, 'athleteHealth.read')).toBe(false);
    expect(check(MATRIX_ACTORS.admin, 'athleteHealth.update', { athleteId: '' })).toBe(false);
  });
});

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

// M7 spec §4.1 and M7-D30, written out per cell. The SUS card number follows the CPF's rule:
// never coaches.
const STAFF: readonly MatrixRole[] = ['admin', 'management'];
const FAMILY: readonly MatrixRole[] = ['athlete self', 'guardian of'];

describe('athleteCbat policy (M7 §4.1)', () => {
  it.each(matrixRows({ 'athleteCbat.read': [...STAFF, 'coach of athlete', ...FAMILY] }))(
    '$role → $action of athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, { athleteId: 'athlete-1' })).toBe(allowed);
    },
  );

  it.each(
    matrixRows({
      'athleteCbat.readSusCardNumber': [...STAFF, ...FAMILY],
      'athleteCbat.update': [...STAFF, ...FAMILY],
    }),
  )('$role → $action of athlete-1: $allowed', ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action, { athleteId: 'athlete-1' })).toBe(allowed);
  });

  it('denies every action, admin included, on an unusable athlete', () => {
    for (const athlete of [...GARBAGE, { athleteId: '' }]) {
      for (const role of MATRIX_ROLES) {
        for (const action of [
          'athleteCbat.read',
          'athleteCbat.readSusCardNumber',
          'athleteCbat.update',
        ]) {
          expect(check(MATRIX_ACTORS[role], action, athlete)).toBe(false);
        }
      }
    }
  });

  it('gives a coach the SUS number only of an athlete they are family of', () => {
    expect(
      check(COMBINED_ACTORS.coachAndGuardianOfAthlete, 'athleteCbat.readSusCardNumber', {
        athleteId: 'athlete-1',
      }),
    ).toBe(true);
    expect(
      check(COMBINED_ACTORS.coachAndGuardianOfOther, 'athleteCbat.readSusCardNumber', {
        athleteId: 'athlete-1',
      }),
    ).toBe(false);
  });
});

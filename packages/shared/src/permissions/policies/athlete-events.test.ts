import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import { GARBAGE } from '../testing/m5-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

// M7 spec §4.1 and M7-D14: the agenda of one athlete.
const ALLOWED: readonly MatrixRole[] = [
  'admin',
  'management',
  'coach of athlete',
  'athlete self',
  'guardian of',
];

describe('athleteEvents policy (M7 §4.1)', () => {
  it.each(matrixRows({ 'athleteEvents.read': ALLOWED }))(
    '$role → $action of athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, { athleteId: 'athlete-1' })).toBe(allowed);
    },
  );

  it('denies read, admin included, on an unusable athlete', () => {
    for (const athlete of [...GARBAGE, { athleteId: '' }]) {
      for (const role of MATRIX_ROLES) {
        expect(check(MATRIX_ACTORS[role], 'athleteEvents.read', athlete)).toBe(false);
      }
    }
  });
});

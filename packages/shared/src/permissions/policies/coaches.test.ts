import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import { MATRIX_ACTORS, matrixRows, STAFF_AND_COACHES } from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('coaches policy', () => {
  it.each(matrixRows({ 'coaches.list': STAFF_AND_COACHES }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );
});

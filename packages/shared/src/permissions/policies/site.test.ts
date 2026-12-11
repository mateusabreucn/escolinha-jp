import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import { MATRIX_ACTORS, matrixRows, STAFF } from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('site policy (M9-D13)', () => {
  it.each(matrixRows({ 'site.manage': STAFF }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );
});

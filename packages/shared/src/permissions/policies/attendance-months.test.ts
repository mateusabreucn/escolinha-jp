import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import { MATRIX_ACTORS, matrixRows, STAFF } from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('attendanceMonths policy', () => {
  // M6-D12: only management and admin reopen a closed month and close a reopening.
  it.each(matrixRows({ 'attendanceMonths.reopen': STAFF, 'attendanceMonths.close': STAFF }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );
});

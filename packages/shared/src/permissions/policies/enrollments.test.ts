import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import { MATRIX_ACTORS, matrixRows, STAFF } from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('enrollments policy', () => {
  it.each(
    matrixRows({
      'enrollments.list': STAFF,
      'enrollments.read': STAFF,
      'enrollments.update': STAFF,
      'enrollments.review': STAFF,
    }),
  )('$role → $action: $allowed', ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
  });
});

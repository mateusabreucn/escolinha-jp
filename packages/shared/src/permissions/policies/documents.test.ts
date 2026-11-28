import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  matrixRows,
  STAFF,
  STAFF_AND_FAMILY,
  TARGET_ATHLETE,
} from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('documents policy', () => {
  it.each(
    matrixRows({
      'documents.read': STAFF_AND_FAMILY,
      'documents.upload': STAFF_AND_FAMILY,
    }),
  )('$role → $action on athlete-1: $allowed', ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action, TARGET_ATHLETE)).toBe(allowed);
  });

  // The review queue spans every athlete, so the rule takes no athlete.
  it.each(matrixRows({ 'documents.review': STAFF }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  it('denies admin without a usable athlete id', () => {
    expect(check(MATRIX_ACTORS.admin, 'documents.read')).toBe(false);
    expect(check(MATRIX_ACTORS.admin, 'documents.upload', { athleteId: '' })).toBe(false);
  });
});

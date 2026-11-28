import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import { MATRIX_ACTORS, MATRIX_ROLES, matrixRows, STAFF } from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('catalogs policy', () => {
  // `catalogs.read` is "any session": every signed-in actor, with or without roles.
  it.each(matrixRows({ 'catalogs.read': MATRIX_ROLES, 'catalogs.manage': STAFF }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  it('denies catalogs.read without a session', () => {
    expect(can(null, 'catalogs.read')).toBe(false);
  });
});

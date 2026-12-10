import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import { MATRIX_ACTORS, matrixRows, STAFF } from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('inventoryItems policy (M8 §4.1)', () => {
  // Management and admin only; coaches, athletes and guardians are always denied (M8-D20).
  it.each(
    matrixRows({
      'inventoryItems.list': STAFF,
      'inventoryItems.read': STAFF,
      'inventoryItems.create': STAFF,
      'inventoryItems.update': STAFF,
      'inventoryItems.delete': STAFF,
      'inventoryItems.deactivate': STAFF,
      'inventoryItems.reactivate': STAFF,
    }),
  )('$role → $action: $allowed', ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
  });
});

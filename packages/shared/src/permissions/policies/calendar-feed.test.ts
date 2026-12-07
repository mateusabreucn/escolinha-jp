import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import { MATRIX_ACTORS, MATRIX_ROLES, matrixRows } from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor | null, action: string, resource?: unknown) => boolean;

describe('calendarFeed policy (M7 §4.1)', () => {
  // M7-D13: any signed-in user manages their own link (the routes are under `/me`).
  it.each(matrixRows({ 'calendarFeed.manage': MATRIX_ROLES }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  it('denies without an actor', () => {
    expect(check(null, 'calendarFeed.manage')).toBe(false);
  });
});

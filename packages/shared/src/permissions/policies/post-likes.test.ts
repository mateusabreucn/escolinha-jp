import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  STAFF,
  STAFF_FAMILY_AND_COACH,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import {
  ACTIVE_FAMILY_SCOPE,
  DELETED_POST,
  POST_EVERYONE,
  POST_FOR_ATHLETE_1,
  POST_FOR_ATHLETE_2,
  UNUSABLE_POSTS,
} from '../testing/m8-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('postLikes policy (M8 §4.1)', () => {
  it.each(matrixRows({ 'postLikes.set': MATRIX_ROLES }))(
    '$role → $action on a post aimed at everyone: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, POST_EVERYONE)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'postLikes.set': STAFF_FAMILY_AND_COACH }))(
    '$role → $action on a post aimed at athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, { ...POST_FOR_ATHLETE_1, scope: ACTIVE_FAMILY_SCOPE }),
      ).toBe(allowed);
    },
  );

  const ATHLETE_2_AUDIENCE: readonly MatrixRole[] = [
    ...STAFF,
    'coach of another athlete',
    'another athlete',
    'guardian of another athlete',
  ];
  it.each(matrixRows({ 'postLikes.set': ATHLETE_2_AUDIENCE }))(
    '$role → $action on a post aimed at athlete-2: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, { ...POST_FOR_ATHLETE_2, scope: ACTIVE_FAMILY_SCOPE }),
      ).toBe(allowed);
    },
  );

  it('denies set on a deleted post, admin included', () => {
    for (const role of MATRIX_ROLES) {
      expect(check(MATRIX_ACTORS[role], 'postLikes.set', DELETED_POST)).toBe(false);
    }
  });

  it('denies set, admin included, on unusable posts', () => {
    for (const post of UNUSABLE_POSTS) {
      expect(check(MATRIX_ACTORS.admin, 'postLikes.set', post)).toBe(false);
    }
  });
});

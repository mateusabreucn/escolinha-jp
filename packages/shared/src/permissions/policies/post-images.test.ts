import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  STAFF,
  STAFF_AND_COACHES,
  STAFF_FAMILY_AND_COACH,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import {
  DELETED_POST,
  OWN_POST,
  POST_EVERYONE,
  POST_FOR_ATHLETE_1,
  POST_FOR_ATHLETE_2,
  UNUSABLE_POSTS,
} from '../testing/m8-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('postImages policy (M8 §4.1)', () => {
  it.each(matrixRows({ 'postImages.upload': STAFF, 'postImages.remove': STAFF }))(
    "$role → $action on another author's post: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, POST_EVERYONE)).toBe(allowed);
    },
  );

  it.each(
    matrixRows({ 'postImages.upload': STAFF_AND_COACHES, 'postImages.remove': STAFF_AND_COACHES }),
  )('$role → $action on own post: $allowed', ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action, OWN_POST)).toBe(allowed);
  });

  it.each(matrixRows({ 'postImages.read': MATRIX_ROLES }))(
    '$role → $action on a post aimed at everyone: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, POST_EVERYONE)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'postImages.read': STAFF_FAMILY_AND_COACH }))(
    '$role → $action on a post aimed at athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, POST_FOR_ATHLETE_1)).toBe(allowed);
    },
  );

  const ATHLETE_2_AUDIENCE: readonly MatrixRole[] = [
    ...STAFF,
    'coach of another athlete',
    'another athlete',
    'guardian of another athlete',
  ];
  it.each(matrixRows({ 'postImages.read': ATHLETE_2_AUDIENCE }))(
    '$role → $action on a post aimed at athlete-2: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, POST_FOR_ATHLETE_2)).toBe(allowed);
    },
  );

  it('denies upload, remove and read on a deleted post, admin included', () => {
    for (const action of ['postImages.upload', 'postImages.remove', 'postImages.read']) {
      for (const role of MATRIX_ROLES) {
        expect(check(MATRIX_ACTORS[role], action, DELETED_POST)).toBe(false);
      }
    }
  });

  it('denies all actions, admin included, on unusable posts', () => {
    for (const post of UNUSABLE_POSTS) {
      for (const action of ['postImages.upload', 'postImages.remove', 'postImages.read']) {
        expect(check(MATRIX_ACTORS.admin, action, post)).toBe(false);
      }
    }
  });
});

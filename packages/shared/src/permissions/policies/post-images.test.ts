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
  GROUP_1,
  OWN_POST,
  OWN_POST_EVERYONE,
  OWN_POST_GROUP_1,
  OWN_POST_LOST_ATHLETE,
  OWN_POST_LOST_GROUP,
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
    matrixRows({
      'postImages.upload': [...STAFF, 'coach of athlete'],
      'postImages.remove': [...STAFF, 'coach of athlete'],
    }),
  )('$role → $action on own post aimed at athlete-1: $allowed', ({ role, action, allowed }) => {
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
  it.each(matrixRows({ 'postImages.read': ATHLETE_2_AUDIENCE }))(
    '$role → $action on a post aimed at athlete-2: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, { ...POST_FOR_ATHLETE_2, scope: ACTIVE_FAMILY_SCOPE }),
      ).toBe(allowed);
    },
  );

  it('denies a coach uploading or removing images on own post outside M8-D3 scope', () => {
    const coach = MATRIX_ACTORS['coach of athlete'];
    const coachWithGroup1 = { coachedGroupIds: [GROUP_1] };

    for (const action of ['postImages.upload', 'postImages.remove']) {
      expect(check(coach, action, OWN_POST_EVERYONE)).toBe(false);
      expect(check(coach, action, { ...OWN_POST_LOST_GROUP, scope: coachWithGroup1 })).toBe(false);
      expect(check(coach, action, OWN_POST_LOST_ATHLETE)).toBe(false);
      // In-scope own posts remain allowed for the coach.
      expect(check(coach, action, OWN_POST)).toBe(true);
      expect(check(coach, action, { ...OWN_POST_GROUP_1, scope: coachWithGroup1 })).toBe(true);
      // Staff remain allowed regardless of targets.
      expect(check(MATRIX_ACTORS.management, action, OWN_POST_EVERYONE)).toBe(true);
      expect(check(MATRIX_ACTORS.admin, action, OWN_POST_LOST_GROUP)).toBe(true);
    }
  });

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

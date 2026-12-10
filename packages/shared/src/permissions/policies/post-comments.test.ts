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
  COMMENT_ON_DELETED_POST,
  DELETED_OWN_COMMENT,
  DELETED_POST,
  OTHER_COMMENT,
  OWN_COMMENT,
  POST_EVERYONE,
  POST_FOR_ATHLETE_1,
  POST_FOR_ATHLETE_2,
  UNUSABLE_POST_COMMENTS,
  UNUSABLE_POSTS,
} from '../testing/m8-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('postComments policy (M8 §4.1)', () => {
  it.each(matrixRows({ 'postComments.read': MATRIX_ROLES }))(
    '$role → $action on a post aimed at everyone: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, POST_EVERYONE)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'postComments.read': STAFF_FAMILY_AND_COACH }))(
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
  it.each(matrixRows({ 'postComments.read': ATHLETE_2_AUDIENCE }))(
    '$role → $action on a post aimed at athlete-2: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, { ...POST_FOR_ATHLETE_2, scope: ACTIVE_FAMILY_SCOPE }),
      ).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'postComments.create': MATRIX_ROLES }))(
    '$role → $action on an open post aimed at everyone: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, { ...POST_EVERYONE, commentsOpen: true })).toBe(
        allowed,
      );
    },
  );

  it.each(matrixRows({ 'postComments.create': STAFF_FAMILY_AND_COACH }))(
    '$role → $action on an open post aimed at athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, {
          ...POST_FOR_ATHLETE_1,
          commentsOpen: true,
          scope: ACTIVE_FAMILY_SCOPE,
        }),
      ).toBe(allowed);
    },
  );

  it('denies creating a comment when comments are closed, while keeping read allowed', () => {
    for (const role of MATRIX_ROLES) {
      expect(
        check(MATRIX_ACTORS[role], 'postComments.create', {
          ...POST_EVERYONE,
          commentsOpen: false,
        }),
      ).toBe(false);
      expect(check(MATRIX_ACTORS[role], 'postComments.read', POST_EVERYONE)).toBe(true);
    }
  });

  // Own comment: every role that reaches the post edits and deletes its own comment.
  it.each(matrixRows({ 'postComments.update': MATRIX_ROLES, 'postComments.delete': MATRIX_ROLES }))(
    '$role → $action on own comment: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OWN_COMMENT)).toBe(allowed);
    },
  );

  // Another user's comment: nobody edits (not even admin/management); only staff deletes.
  it.each(matrixRows({ 'postComments.update': [], 'postComments.delete': STAFF }))(
    "$role → $action on another user's comment: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OTHER_COMMENT)).toBe(allowed);
    },
  );

  it('denies update and delete on a comment of an unreachable post', () => {
    const commentOnAthlete2Post = {
      ...POST_FOR_ATHLETE_2,
      comment: { commentId: 'c-a2', authorUserId: 'user-1', deleted: false },
    };
    // Guardian of athlete-1 does not reach a post aimed at athlete-2.
    expect(check(MATRIX_ACTORS['guardian of'], 'postComments.update', commentOnAthlete2Post)).toBe(
      false,
    );
    expect(check(MATRIX_ACTORS['guardian of'], 'postComments.delete', commentOnAthlete2Post)).toBe(
      false,
    );
  });

  it('denies update and delete on a deleted comment or a deleted post, admin included', () => {
    for (const role of MATRIX_ROLES) {
      expect(check(MATRIX_ACTORS[role], 'postComments.read', DELETED_POST)).toBe(false);
      expect(
        check(MATRIX_ACTORS[role], 'postComments.create', { ...DELETED_POST, commentsOpen: true }),
      ).toBe(false);
      expect(check(MATRIX_ACTORS[role], 'postComments.update', DELETED_OWN_COMMENT)).toBe(false);
      expect(check(MATRIX_ACTORS[role], 'postComments.delete', DELETED_OWN_COMMENT)).toBe(false);
      expect(check(MATRIX_ACTORS[role], 'postComments.update', COMMENT_ON_DELETED_POST)).toBe(
        false,
      );
      expect(check(MATRIX_ACTORS[role], 'postComments.delete', COMMENT_ON_DELETED_POST)).toBe(
        false,
      );
    }
  });

  it('denies all actions, admin included, on unusable refs', () => {
    for (const post of UNUSABLE_POSTS) {
      expect(check(MATRIX_ACTORS.admin, 'postComments.read', post)).toBe(false);
      expect(check(MATRIX_ACTORS.admin, 'postComments.create', post)).toBe(false);
    }
    expect(
      check(MATRIX_ACTORS.admin, 'postComments.create', { ...POST_EVERYONE, commentsOpen: 'yes' }),
    ).toBe(false);
    for (const comment of UNUSABLE_POST_COMMENTS) {
      expect(check(MATRIX_ACTORS.admin, 'postComments.update', comment)).toBe(false);
      expect(check(MATRIX_ACTORS.admin, 'postComments.delete', comment)).toBe(false);
    }
  });
});

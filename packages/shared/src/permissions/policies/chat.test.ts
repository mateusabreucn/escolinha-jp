import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  ACTOR_USER_ID,
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  STAFF,
  STAFF_FAMILY_AND_COACH,
  TARGET_ATHLETE,
} from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';
import { chatPolicy } from './chat.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

const WITH_LOGIN = { ...TARGET_ATHLETE, athleteHasActiveLogin: true };
const WITHOUT_LOGIN = { ...TARGET_ATHLETE, athleteHasActiveLogin: false };
const OTHER_USER_ID = 'user-2';

const message = (values: Partial<{ authorUserId: string; deleted: boolean }> = {}) => ({
  ...TARGET_ATHLETE,
  message: { authorUserId: ACTOR_USER_ID, deleted: false, ...values },
});

describe('chat policy: read', () => {
  it.each(matrixRows({ 'chat.read': STAFF_FAMILY_AND_COACH }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, TARGET_ATHLETE)).toBe(allowed);
    },
  );
});

describe('chat policy: post', () => {
  it.each(matrixRows({ 'chat.post': [...STAFF, 'coach of athlete', 'athlete self'] }))(
    '$role → $action when the athlete has an active login: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, WITH_LOGIN)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'chat.post': STAFF_FAMILY_AND_COACH }))(
    '$role → $action when the athlete has no active login: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, WITHOUT_LOGIN)).toBe(allowed);
    },
  );

  it('keeps a guardian read-only when the login state is unknown', () => {
    for (const athleteHasActiveLogin of [undefined, null, 'false', 0]) {
      const resource = { ...TARGET_ATHLETE, athleteHasActiveLogin };
      expect(check(MATRIX_ACTORS['guardian of'], 'chat.read', resource)).toBe(true);
      expect(check(MATRIX_ACTORS['guardian of'], 'chat.post', resource)).toBe(false);
    }
  });

  it('lets a guardian who also coaches the athlete post as a coach', () => {
    const coachMother: Actor = {
      ...MATRIX_ACTORS['coach of athlete'],
      derived: {
        athleteIds: [],
        guardianOfAthleteIds: ['athlete-1'],
        coachedAthleteIds: ['athlete-1'],
      },
    };
    expect(check(coachMother, 'chat.post', WITH_LOGIN)).toBe(true);
  });
});

describe('chat policy: delete', () => {
  it.each(matrixRows({ 'chat.delete': STAFF_FAMILY_AND_COACH }))(
    '$role → $action of their own message: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, message())).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'chat.delete': STAFF }))(
    "$role → $action of someone else's message: $allowed",
    ({ role, action, allowed }) => {
      const resource = message({ authorUserId: OTHER_USER_ID });
      expect(check(MATRIX_ACTORS[role], action, resource)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'chat.delete': [] }))(
    '$role → $action of a deleted message: $allowed',
    ({ role, action, allowed }) => {
      for (const authorUserId of [ACTOR_USER_ID, OTHER_USER_ID]) {
        const resource = message({ authorUserId, deleted: true });
        expect(check(MATRIX_ACTORS[role], action, resource)).toBe(allowed);
      }
    },
  );

  it('denies everyone, admin included, when the message is malformed or its state unknown', () => {
    for (const resource of [
      TARGET_ATHLETE,
      { ...TARGET_ATHLETE, message: null },
      message({ authorUserId: '' }),
      { ...TARGET_ATHLETE, message: { authorUserId: ACTOR_USER_ID } },
      { ...TARGET_ATHLETE, message: { authorUserId: ACTOR_USER_ID, deleted: 0 } },
    ]) {
      for (const role of MATRIX_ROLES) {
        expect(check(MATRIX_ACTORS[role], 'chat.delete', resource)).toBe(false);
      }
    }
  });
});

describe('chat policy: shape', () => {
  it('declares read, post and delete', () => {
    expect(Object.keys(chatPolicy.rules).sort()).toEqual(['delete', 'post', 'read']);
  });

  it('denies every action, admin included, without an athlete', () => {
    for (const athleteId of [undefined, null, '', 1]) {
      const resource = { ...message(), athleteId, athleteHasActiveLogin: false };
      for (const action of ['chat.read', 'chat.post', 'chat.delete']) {
        expect(check(MATRIX_ACTORS.admin, action, resource)).toBe(false);
        expect(check(MATRIX_ACTORS['athlete self'], action, resource)).toBe(false);
      }
    }
    expect(check(MATRIX_ACTORS.admin, 'chat.read')).toBe(false);
  });
});

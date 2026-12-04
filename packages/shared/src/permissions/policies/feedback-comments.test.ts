import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  ACTOR_USER_ID,
  COACHES,
  MATRIX_ACTORS,
  matrixRows,
  STAFF,
} from '../testing/matrix-actors.js';
import {
  ASSIGNMENT_OF_COACHED_GROUP,
  ASSIGNMENT_OF_OTHER_GROUP,
  OTHERS_INDIVIDUAL_ASSIGNMENT,
} from '../testing/m5-resources.js';
import type { Actor } from '../types.js';
import { feedbackCommentsPolicy } from './feedback-comments.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

const FAMILY = ['athlete self', 'guardian of'] as const;
const MANAGED = {
  feedbackId: 'feedback-1',
  athleteId: 'athlete-1',
  assignment: ASSIGNMENT_OF_COACHED_GROUP,
};
const UNMANAGED = { ...MANAGED, assignment: ASSIGNMENT_OF_OTHER_GROUP };
const THREAD_OF_MANAGED = [...STAFF, ...COACHES, ...FAMILY];
const THREAD_OF_UNMANAGED = [...STAFF, ...FAMILY];

/** The thread as written to: whether the athlete can log in decides if a guardian posts. */
const withLogin = (thread: typeof MANAGED) => ({ ...thread, athleteHasActiveLogin: true });
const withoutLogin = (thread: typeof MANAGED) => ({ ...thread, athleteHasActiveLogin: false });

const OTHER_USER_ID = 'user-2';
const comment = (
  thread: ReturnType<typeof withLogin>,
  values: Partial<{ authorUserId: string; deleted: boolean; staffRepliedAfter: boolean }> = {},
) => ({
  ...thread,
  comment: {
    authorUserId: ACTOR_USER_ID,
    deleted: false,
    staffRepliedAfter: false,
    ...values,
  },
});

describe('feedbackComments policy: read', () => {
  it.each(matrixRows({ 'feedbackComments.read': THREAD_OF_MANAGED }))(
    '$role → $action on the thread of an assignment they manage: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, MANAGED)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'feedbackComments.read': THREAD_OF_UNMANAGED }))(
    '$role → $action on the thread of an assignment they do not manage: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, UNMANAGED)).toBe(allowed);
    },
  );
});

describe('feedbackComments policy: individual assignment of another coach (DEV-184)', () => {
  const INDIVIDUAL = { ...MANAGED, assignment: OTHERS_INDIVIDUAL_ASSIGNMENT };

  it.each(matrixRows({ 'feedbackComments.read': [...STAFF, 'coach of athlete', ...FAMILY] }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, INDIVIDUAL)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'feedbackComments.post': [...STAFF, 'coach of athlete', 'athlete self'] }))(
    '$role → $action when the athlete has an active login: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, withLogin(INDIVIDUAL))).toBe(allowed);
    },
  );
});

describe('feedbackComments policy: post (DEV-172)', () => {
  it.each(matrixRows({ 'feedbackComments.post': [...STAFF, ...COACHES, 'athlete self'] }))(
    '$role → $action when the athlete has an active login: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, withLogin(MANAGED))).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'feedbackComments.post': THREAD_OF_MANAGED }))(
    '$role → $action when the athlete has no active login: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, withoutLogin(MANAGED))).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'feedbackComments.post': THREAD_OF_UNMANAGED }))(
    '$role → $action on an assignment they do not manage, athlete without login: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, withoutLogin(UNMANAGED))).toBe(allowed);
    },
  );

  it('keeps a guardian read-only when the login state is unknown', () => {
    for (const athleteHasActiveLogin of [undefined, null, 'false', 0]) {
      expect(
        check(MATRIX_ACTORS['guardian of'], 'feedbackComments.post', {
          ...MANAGED,
          athleteHasActiveLogin,
        }),
      ).toBe(false);
    }
  });
});

describe('feedbackComments policy: edit and delete (DEV-172)', () => {
  const POSTERS_WITHOUT_LOGIN = THREAD_OF_MANAGED;

  it.each(
    matrixRows({
      'feedbackComments.edit': POSTERS_WITHOUT_LOGIN,
      'feedbackComments.delete': POSTERS_WITHOUT_LOGIN,
    }),
  )(
    '$role → $action of their own comment, no staff reply yet: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, comment(withoutLogin(MANAGED)))).toBe(allowed);
    },
  );

  it.each(
    matrixRows({
      'feedbackComments.edit': [...STAFF, ...COACHES],
      'feedbackComments.delete': [...STAFF, ...COACHES],
    }),
  )(
    '$role → $action of their own comment after a staff reply (family locked, 409): $allowed',
    ({ role, action, allowed }) => {
      const resource = comment(withoutLogin(MANAGED), { staffRepliedAfter: true });
      expect(check(MATRIX_ACTORS[role], action, resource)).toBe(allowed);
    },
  );

  it.each(
    matrixRows({
      'feedbackComments.edit': [...STAFF, ...COACHES, 'athlete self'],
      'feedbackComments.delete': [...STAFF, ...COACHES, 'athlete self'],
    }),
  )(
    '$role → $action of their own comment once the athlete has a login: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, comment(withLogin(MANAGED)))).toBe(allowed);
    },
  );

  it.each(
    matrixRows({
      'feedbackComments.edit': [],
      'feedbackComments.delete': STAFF,
    }),
  )(
    "$role → $action of someone else's comment, even after a reply: $allowed",
    ({ role, action, allowed }) => {
      for (const staffRepliedAfter of [false, true]) {
        const resource = comment(withoutLogin(MANAGED), {
          authorUserId: OTHER_USER_ID,
          staffRepliedAfter,
        });
        expect(check(MATRIX_ACTORS[role], action, resource)).toBe(allowed);
      }
    },
  );

  it.each(matrixRows({ 'feedbackComments.edit': [], 'feedbackComments.delete': [] }))(
    '$role → $action of a deleted comment: $allowed',
    ({ role, action, allowed }) => {
      for (const authorUserId of [ACTOR_USER_ID, OTHER_USER_ID]) {
        const resource = comment(withoutLogin(MANAGED), { authorUserId, deleted: true });
        expect(check(MATRIX_ACTORS[role], action, resource)).toBe(allowed);
      }
    },
  );

  it.each(
    matrixRows({
      'feedbackComments.edit': THREAD_OF_UNMANAGED,
      'feedbackComments.delete': THREAD_OF_UNMANAGED,
    }),
  )(
    '$role → $action of their own comment on an assignment they no longer manage: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, comment(withoutLogin(UNMANAGED)))).toBe(allowed);
    },
  );

  it('fails closed for family when the reply state or the deleted flag is unknown', () => {
    for (const unknown of [undefined, null, 'false', 0]) {
      const thread = withoutLogin(MANAGED);
      const replied = {
        ...thread,
        comment: { authorUserId: ACTOR_USER_ID, deleted: false, staffRepliedAfter: unknown },
      };
      const deleted = {
        ...thread,
        comment: { authorUserId: ACTOR_USER_ID, deleted: unknown, staffRepliedAfter: false },
      };
      for (const role of FAMILY) {
        expect(check(MATRIX_ACTORS[role], 'feedbackComments.edit', replied)).toBe(false);
        expect(check(MATRIX_ACTORS[role], 'feedbackComments.delete', replied)).toBe(false);
      }
      expect(check(MATRIX_ACTORS.admin, 'feedbackComments.edit', deleted)).toBe(false);
      expect(check(MATRIX_ACTORS.admin, 'feedbackComments.delete', deleted)).toBe(false);
    }
  });

  it('treats a staff member who is also family as family for their own lock', () => {
    const managementMother: Actor = {
      ...MATRIX_ACTORS.management,
      derived: { athleteIds: [], guardianOfAthleteIds: ['athlete-1'] },
    };
    const coachAthlete: Actor = {
      ...MATRIX_ACTORS.coach,
      derived: { athleteIds: ['athlete-1'], guardianOfAthleteIds: [] },
    };
    const replied = comment(withLogin(MANAGED), { staffRepliedAfter: true });
    expect(check(managementMother, 'feedbackComments.edit', replied)).toBe(false);
    expect(check(coachAthlete, 'feedbackComments.edit', replied)).toBe(false);
    expect(check(coachAthlete, 'feedbackComments.delete', replied)).toBe(false);
    // Management still deletes any comment, its own included.
    expect(check(managementMother, 'feedbackComments.delete', replied)).toBe(true);
    // Both still post as managers, even though the athlete has a login.
    expect(check(managementMother, 'feedbackComments.post', withLogin(MANAGED))).toBe(true);
  });

  it('denies every comment action, admin included, on a malformed resource', () => {
    for (const resource of [
      undefined,
      null,
      withoutLogin(MANAGED),
      { ...comment(withoutLogin(MANAGED)), feedbackId: '' },
      { ...withoutLogin(MANAGED), comment: null },
      comment(withoutLogin(MANAGED), { authorUserId: '' }),
    ]) {
      expect(check(MATRIX_ACTORS.admin, 'feedbackComments.edit', resource)).toBe(false);
      expect(check(MATRIX_ACTORS.admin, 'feedbackComments.delete', resource)).toBe(false);
    }
  });
});

describe('feedbackComments policy: shape', () => {
  it('declares read, post, edit and delete', () => {
    expect(Object.keys(feedbackCommentsPolicy.rules).sort()).toEqual([
      'delete',
      'edit',
      'post',
      'read',
    ]);
  });

  it('denies every thread action, admin included, without a sent answer', () => {
    for (const feedback of [
      undefined,
      null,
      { ...withoutLogin(MANAGED), feedbackId: '' },
      {
        athleteId: 'athlete-1',
        assignment: ASSIGNMENT_OF_COACHED_GROUP,
        athleteHasActiveLogin: false,
      },
    ]) {
      expect(check(MATRIX_ACTORS.admin, 'feedbackComments.read', feedback)).toBe(false);
      expect(check(MATRIX_ACTORS.admin, 'feedbackComments.post', feedback)).toBe(false);
      expect(check(MATRIX_ACTORS['athlete self'], 'feedbackComments.post', feedback)).toBe(false);
    }
  });
});

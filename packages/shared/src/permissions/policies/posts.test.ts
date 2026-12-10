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
  ACTIVE_FAMILY_SCOPE,
  DELETED_POST,
  GROUP_1,
  GROUP_2,
  OWN_POST,
  OWN_POST_EVERYONE,
  OWN_POST_LOST_ATHLETE,
  OWN_POST_LOST_GROUP,
  POST_EVERYONE,
  POST_FOR_ATHLETE_1,
  POST_FOR_ATHLETE_2,
  POST_FOR_ATHLETES_ROLE,
  POST_FOR_COACHES,
  POST_FOR_GROUP_1,
  POST_FOR_GUARDIANS_ROLE,
  UNUSABLE_POSTS,
} from '../testing/m8-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

const EVERYONE: readonly MatrixRole[] = MATRIX_ROLES;

describe('posts policy (M8 §4.1)', () => {
  it.each(
    matrixRows({
      'posts.list': EVERYONE,
      'posts.highlights': EVERYONE,
      'posts.unreadCount': EVERYONE,
      'posts.markSeen': EVERYONE,
    }),
  )('$role → $action: $allowed', ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
  });

  it.each(matrixRows({ 'posts.read': EVERYONE }))(
    '$role → $action on a post aimed at everyone: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, POST_EVERYONE)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'posts.read': STAFF_FAMILY_AND_COACH }))(
    '$role → $action on a post aimed at athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, { ...POST_FOR_ATHLETE_1, scope: ACTIVE_FAMILY_SCOPE }),
      ).toBe(allowed);
    },
  );

  // Denied case: guardian of athlete-1 on a post aimed at athlete-2.
  const ATHLETE_2_AUDIENCE: readonly MatrixRole[] = [
    ...STAFF,
    'coach of another athlete',
    'another athlete',
    'guardian of another athlete',
  ];
  it.each(matrixRows({ 'posts.read': ATHLETE_2_AUDIENCE }))(
    '$role → $action on a post aimed at athlete-2: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, { ...POST_FOR_ATHLETE_2, scope: ACTIVE_FAMILY_SCOPE }),
      ).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'posts.read': STAFF_AND_COACHES }))(
    '$role → $action on a post aimed at role coach: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, POST_FOR_COACHES)).toBe(allowed);
    },
  );

  it('reaches a group post only for staff, group coaches, and athletes/guardians in that group', () => {
    const withCoachedGroup = { ...POST_FOR_GROUP_1, scope: { coachedGroupIds: [GROUP_1] } };
    expect(check(MATRIX_ACTORS.coach, 'posts.read', withCoachedGroup)).toBe(true);
    expect(check(MATRIX_ACTORS['ex-coach of athlete'], 'posts.read', withCoachedGroup)).toBe(false);
    expect(
      check(MATRIX_ACTORS.coach, 'posts.read', {
        ...POST_FOR_GROUP_1,
        scope: { coachedGroupIds: [GROUP_2] },
      }),
    ).toBe(false);

    const withMemberGroup = { ...POST_FOR_GROUP_1, scope: { athleteGroupIds: [GROUP_1] } };
    expect(check(MATRIX_ACTORS['athlete self'], 'posts.read', withMemberGroup)).toBe(true);
    expect(check(MATRIX_ACTORS['guardian of'], 'posts.read', withMemberGroup)).toBe(true);
    expect(
      check(MATRIX_ACTORS['guardian of'], 'posts.read', {
        ...POST_FOR_GROUP_1,
        scope: { athleteGroupIds: [GROUP_1], personDeleted: true },
      }),
    ).toBe(false);
  });

  it('never lets an inactive athlete or spoofed activeLinkedAthleteIds reach an athlete post', () => {
    expect(
      check(MATRIX_ACTORS['athlete self'], 'posts.read', {
        ...POST_FOR_ATHLETE_1,
        scope: { activeAthleteIds: [] },
      }),
    ).toBe(false);
    expect(
      check(MATRIX_ACTORS['guardian of'], 'posts.read', {
        ...POST_FOR_ATHLETE_2,
        scope: { activeLinkedAthleteIds: ['athlete-2'] },
      }),
    ).toBe(false);
  });

  it('denies read on a deleted post for everyone, admin and author included', () => {
    for (const role of MATRIX_ROLES) {
      expect(check(MATRIX_ACTORS[role], 'posts.read', DELETED_POST)).toBe(false);
    }
  });

  // posts.create: staff on any target; coach only on own groups and own athletes, no pin, no public.
  it.each(matrixRows({ 'posts.create': STAFF }))(
    '$role → $action targeting everyone: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, { targets: [{ kind: 'everyone' }] })).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'posts.create': STAFF }))(
    '$role → $action targeting a role: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, { targets: [{ kind: 'role', role: 'athlete' }] }),
      ).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'posts.create': [...STAFF, 'coach of athlete'] }))(
    '$role → $action targeting athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, {
          targets: [{ kind: 'athlete', athleteId: 'athlete-1' }],
        }),
      ).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'posts.create': STAFF_AND_COACHES }))(
    '$role → $action targeting coached group-1: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, {
          targets: [{ kind: 'group', groupId: GROUP_1 }],
          scope: { coachedGroupIds: [GROUP_1] },
        }),
      ).toBe(allowed);
    },
  );

  it('denies a coach creating a post with another group, another athlete, pin, or isPublic', () => {
    const coach = MATRIX_ACTORS['coach of athlete'];
    expect(
      check(coach, 'posts.create', {
        targets: [{ kind: 'group', groupId: GROUP_2 }],
        scope: { coachedGroupIds: [GROUP_1] },
      }),
    ).toBe(false);
    expect(
      check(coach, 'posts.create', {
        targets: [{ kind: 'athlete', athleteId: 'athlete-2' }],
      }),
    ).toBe(false);
    expect(
      check(coach, 'posts.create', {
        targets: [{ kind: 'athlete', athleteId: 'athlete-1' }],
        pin: true,
      }),
    ).toBe(false);
    expect(
      check(coach, 'posts.create', {
        targets: [{ kind: 'athlete', athleteId: 'athlete-1' }],
        isPublic: true,
      }),
    ).toBe(false);
    // Staff can create with pin and isPublic.
    expect(
      check(MATRIX_ACTORS.management, 'posts.create', {
        targets: [{ kind: 'everyone' }],
        pin: true,
        isPublic: true,
      }),
    ).toBe(true);
  });

  // posts.update, posts.delete, posts.closeComments, posts.closePoll
  it.each(
    matrixRows({
      'posts.update': STAFF,
      'posts.delete': STAFF,
      'posts.closeComments': STAFF,
      'posts.closePoll': STAFF,
    }),
  )("$role → $action on another author's post: $allowed", ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action, POST_EVERYONE)).toBe(allowed);
  });

  it.each(
    matrixRows({
      'posts.update': [...STAFF, 'coach of athlete'],
      'posts.delete': STAFF_AND_COACHES,
      'posts.closeComments': STAFF_AND_COACHES,
      'posts.closePoll': STAFF_AND_COACHES,
    }),
  )('$role → $action on own post aimed at athlete-1: $allowed', ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action, OWN_POST)).toBe(allowed);
  });

  it('enforces M8-D3 coach scope when editing own post', () => {
    const coach = MATRIX_ACTORS['coach of athlete'];
    expect(
      check(coach, 'posts.update', {
        ...OWN_POST,
        nextTargets: [{ kind: 'athlete', athleteId: 'athlete-1' }],
      }),
    ).toBe(true);
    expect(
      check(coach, 'posts.update', {
        ...OWN_POST,
        nextTargets: [{ kind: 'group', groupId: GROUP_1 }],
        scope: { coachedGroupIds: [GROUP_1] },
      }),
    ).toBe(true);
    expect(
      check(coach, 'posts.update', {
        ...OWN_POST,
        nextTargets: [{ kind: 'everyone' }],
      }),
    ).toBe(false);
    expect(
      check(coach, 'posts.update', {
        ...OWN_POST,
        nextTargets: [{ kind: 'role', role: 'guardian' }],
      }),
    ).toBe(false);
    expect(
      check(coach, 'posts.update', {
        ...OWN_POST,
        nextTargets: [{ kind: 'group', groupId: GROUP_2 }],
        scope: { coachedGroupIds: [GROUP_1] },
      }),
    ).toBe(false);
    expect(
      check(coach, 'posts.update', {
        ...OWN_POST,
        nextTargets: [{ kind: 'athlete', athleteId: 'athlete-2' }],
      }),
    ).toBe(false);
    expect(check(coach, 'posts.update', { ...OWN_POST, pin: true })).toBe(false);
    expect(check(coach, 'posts.update', { ...OWN_POST, isPublic: true })).toBe(false);
  });

  it('denies a coach updating own post outside M8-D3 scope without narrowing, and allows narrowing back', () => {
    const coach = MATRIX_ACTORS['coach of athlete'];
    const coachWithGroup1 = { coachedGroupIds: [GROUP_1] };

    // Out-of-scope current targets without nextTargets: denied for coach, still allowed for staff.
    expect(check(coach, 'posts.update', OWN_POST_EVERYONE)).toBe(false);
    expect(check(coach, 'posts.update', { ...OWN_POST_LOST_GROUP, scope: coachWithGroup1 })).toBe(
      false,
    );
    expect(check(coach, 'posts.update', OWN_POST_LOST_ATHLETE)).toBe(false);
    expect(check(MATRIX_ACTORS.management, 'posts.update', OWN_POST_EVERYONE)).toBe(true);
    expect(check(MATRIX_ACTORS.admin, 'posts.update', OWN_POST_LOST_GROUP)).toBe(true);

    // Narrowing an out-of-scope own post back to the coach's own group via nextTargets: allowed.
    expect(
      check(coach, 'posts.update', {
        ...OWN_POST_EVERYONE,
        nextTargets: [{ kind: 'group', groupId: GROUP_1 }],
        scope: coachWithGroup1,
      }),
    ).toBe(true);
    expect(
      check(coach, 'posts.update', {
        ...OWN_POST_LOST_GROUP,
        nextTargets: [{ kind: 'group', groupId: GROUP_1 }],
        scope: coachWithGroup1,
      }),
    ).toBe(true);
  });

  it('fails closed when scope or activeAthleteIds / activeLinkedAthleteIds are omitted', () => {
    // Missing scope entirely: inactive athletes must never match role or athlete targets.
    expect(check(MATRIX_ACTORS['athlete self'], 'posts.read', POST_FOR_ATHLETES_ROLE)).toBe(false);
    expect(check(MATRIX_ACTORS['athlete self'], 'posts.read', POST_FOR_ATHLETE_1)).toBe(false);
    expect(check(MATRIX_ACTORS['guardian of'], 'posts.read', POST_FOR_GUARDIANS_ROLE)).toBe(false);
    expect(check(MATRIX_ACTORS['guardian of'], 'posts.read', POST_FOR_ATHLETE_1)).toBe(false);

    // Empty scope (lists omitted): also fails closed.
    expect(
      check(MATRIX_ACTORS['athlete self'], 'posts.read', { ...POST_FOR_ATHLETES_ROLE, scope: {} }),
    ).toBe(false);
    expect(
      check(MATRIX_ACTORS['guardian of'], 'posts.read', { ...POST_FOR_GUARDIANS_ROLE, scope: {} }),
    ).toBe(false);
  });

  it('intersects scope.activeAthleteIds with actor.derived.athleteIds', () => {
    // Spoofed activeAthleteIds not in actor.derived.athleteIds must never grant access.
    expect(
      check(MATRIX_ACTORS['another athlete'], 'posts.read', {
        ...POST_FOR_ATHLETE_1,
        scope: { activeAthleteIds: ['athlete-1'] },
      }),
    ).toBe(false);
    expect(
      check(MATRIX_ACTORS['no role'], 'posts.read', {
        ...POST_FOR_ATHLETES_ROLE,
        scope: { activeAthleteIds: ['athlete-1'] },
      }),
    ).toBe(false);
    expect(
      check(MATRIX_ACTORS['no role'], 'posts.read', {
        ...POST_FOR_ATHLETE_1,
        scope: { activeAthleteIds: ['athlete-1'] },
      }),
    ).toBe(false);
  });

  it('denies update, delete, closeComments and closePoll on a deleted post, admin included', () => {
    for (const action of [
      'posts.update',
      'posts.delete',
      'posts.closeComments',
      'posts.closePoll',
    ]) {
      for (const role of MATRIX_ROLES) {
        expect(check(MATRIX_ACTORS[role], action, DELETED_POST)).toBe(false);
      }
    }
  });

  it.each(matrixRows({ 'posts.pin': STAFF, 'posts.makePublic': STAFF }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  it('denies post-scoped actions, admin included, on unusable inputs', () => {
    for (const post of UNUSABLE_POSTS) {
      for (const action of [
        'posts.read',
        'posts.update',
        'posts.delete',
        'posts.closeComments',
        'posts.closePoll',
      ]) {
        expect(check(MATRIX_ACTORS.admin, action, post)).toBe(false);
      }
    }
    for (const badCreate of [
      undefined,
      null,
      {},
      { targets: [] },
      { targets: 'everyone' },
      { targets: [{ kind: 'everyone' }], pin: 'yes' },
      { targets: [{ kind: 'everyone' }], isPublic: 'yes' },
    ]) {
      expect(check(MATRIX_ACTORS.admin, 'posts.create', badCreate)).toBe(false);
    }
  });
});

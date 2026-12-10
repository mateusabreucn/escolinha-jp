// Test support for the M8 matrix tests; excluded from the build (tsconfig.build.json).
import { ACTOR_USER_ID } from './matrix-actors.js';
import type { Actor, StoredRole } from '../types.js';

export const OTHER_USER_ID = 'user-2';
export const GROUP_1 = 'group-1';
export const GROUP_2 = 'group-2';

/**
 * Active/on_leave athlete ids for matrix fixtures. `toFeedActor` intersects these with each
 * actor's `derived` lists, so every matrix actor only receives their own active ids.
 */
export const ACTIVE_FAMILY_SCOPE = {
  activeAthleteIds: ['athlete-1', 'athlete-2'],
  activeLinkedAthleteIds: ['athlete-1', 'athlete-2'],
} as const;

const actor = (roles: StoredRole[], derived: Partial<Actor['derived']> = {}): Actor => ({
  userId: ACTOR_USER_ID,
  personId: 'person-1',
  roles,
  derived: { athleteIds: [], guardianOfAthleteIds: [], ...derived },
});

/** Combined actors for M8 edge cases (poll voting, coach scope, roles adding up). */
export const M8_COMBINED_ACTORS = {
  managementAndCoach: actor(['management', 'coach'], { coachedAthleteIds: ['athlete-1'] }),
  managementAndAthlete: actor(['management'], { athleteIds: ['athlete-1'] }),
  managementAndGuardian: actor(['management'], { guardianOfAthleteIds: ['athlete-1'] }),
  adminAndCoach: actor(['admin', 'coach']),
  adminAndGuardian: actor(['admin'], { guardianOfAthleteIds: ['athlete-1'] }),
  coachAndGuardianOfOther: actor(['coach'], {
    coachedAthleteIds: ['athlete-1'],
    guardianOfAthleteIds: ['athlete-2'],
  }),
} as const satisfies Record<string, Actor>;

/** A post aimed at everyone, authored by someone else. */
export const POST_EVERYONE = {
  postId: 'post-1',
  authorUserId: OTHER_USER_ID,
  deletedAt: null,
  targets: [{ kind: 'everyone' }],
} as const;

/** A post aimed at athlete-1, authored by someone else. */
export const POST_FOR_ATHLETE_1 = {
  postId: 'post-2',
  authorUserId: OTHER_USER_ID,
  deletedAt: null,
  targets: [{ kind: 'athlete', athleteId: 'athlete-1' }],
} as const;

/** A post aimed at athlete-2, authored by someone else (guardian of athlete-1 must not reach it). */
export const POST_FOR_ATHLETE_2 = {
  postId: 'post-3',
  authorUserId: OTHER_USER_ID,
  deletedAt: null,
  targets: [{ kind: 'athlete', athleteId: 'athlete-2' }],
} as const;

/** A post aimed at group-1, authored by someone else. */
export const POST_FOR_GROUP_1 = {
  postId: 'post-4',
  authorUserId: OTHER_USER_ID,
  deletedAt: null,
  targets: [{ kind: 'group', groupId: GROUP_1 }],
} as const;

/** A post aimed at role: coach. */
export const POST_FOR_COACHES = {
  postId: 'post-5',
  authorUserId: OTHER_USER_ID,
  deletedAt: null,
  targets: [{ kind: 'role', role: 'coach' }],
} as const;

/** A post aimed at role: athlete. */
export const POST_FOR_ATHLETES_ROLE = {
  postId: 'post-5b',
  authorUserId: OTHER_USER_ID,
  deletedAt: null,
  targets: [{ kind: 'role', role: 'athlete' }],
} as const;

/** A post aimed at role: guardian. */
export const POST_FOR_GUARDIANS_ROLE = {
  postId: 'post-5c',
  authorUserId: OTHER_USER_ID,
  deletedAt: null,
  targets: [{ kind: 'role', role: 'guardian' }],
} as const;

/** Own post aimed at everyone (outside coach M8-D3 scope). */
export const OWN_POST_EVERYONE = {
  postId: 'post-6b',
  authorUserId: ACTOR_USER_ID,
  deletedAt: null,
  targets: [{ kind: 'everyone' }],
} as const;

/** Own post aimed at group-2 (lost group when coach only coaches group-1). */
export const OWN_POST_LOST_GROUP = {
  postId: 'post-6c',
  authorUserId: ACTOR_USER_ID,
  deletedAt: null,
  targets: [{ kind: 'group', groupId: GROUP_2 }],
} as const;

/** Own post aimed at athlete-2 (lost athlete when coach only coaches athlete-1). */
export const OWN_POST_LOST_ATHLETE = {
  postId: 'post-6d',
  authorUserId: ACTOR_USER_ID,
  deletedAt: null,
  targets: [{ kind: 'athlete', athleteId: 'athlete-2' }],
} as const;

/** Own post aimed at group-1. */
export const OWN_POST_GROUP_1 = {
  postId: 'post-6e',
  authorUserId: ACTOR_USER_ID,
  deletedAt: null,
  targets: [{ kind: 'group', groupId: GROUP_1 }],
} as const;

/** A post authored by ACTOR_USER_ID (the matrix actor). */
export const OWN_POST = {
  postId: 'post-6',
  authorUserId: ACTOR_USER_ID,
  deletedAt: null,
  targets: [{ kind: 'athlete', athleteId: 'athlete-1' }],
} as const;

/** A soft-deleted post authored by ACTOR_USER_ID, aimed at everyone. */
export const DELETED_POST = {
  postId: 'post-7',
  authorUserId: ACTOR_USER_ID,
  deletedAt: '2026-12-09T12:00:00.000Z',
  targets: [{ kind: 'everyone' }],
} as const;

/** Post refs that no rule may accept, for any actor, admin included. */
export const UNUSABLE_POSTS = [
  undefined,
  null,
  {},
  42,
  'post-1',
  { ...POST_EVERYONE, postId: '' },
  { ...POST_EVERYONE, postId: undefined },
  { ...POST_EVERYONE, authorUserId: '' },
  { ...POST_EVERYONE, authorUserId: undefined },
  { ...POST_EVERYONE, deletedAt: undefined },
  { ...POST_EVERYONE, deletedAt: 123 },
  { ...POST_EVERYONE, targets: undefined },
  { ...POST_EVERYONE, targets: 'everyone' },
  { ...POST_EVERYONE, targets: [{ kind: 'unknown' }] },
  { ...POST_EVERYONE, targets: [{ kind: 'role', role: 'admin' }] },
  { ...POST_EVERYONE, targets: [{ kind: 'group', groupId: '' }] },
  { ...POST_EVERYONE, targets: [{ kind: 'athlete', athleteId: '' }] },
  { ...POST_EVERYONE, scope: 'bad' },
  { ...POST_EVERYONE, scope: { coachedGroupIds: 'group-1' } },
  { ...POST_EVERYONE, scope: { athleteGroupIds: 'group-1' } },
  { ...POST_EVERYONE, scope: { personDeleted: 'yes' } },
] as const;

/** Comment refs on POST_EVERYONE. */
export const OWN_COMMENT = {
  ...POST_EVERYONE,
  comment: {
    commentId: 'comment-1',
    authorUserId: ACTOR_USER_ID,
    deleted: false,
  },
} as const;

export const OTHER_COMMENT = {
  ...POST_EVERYONE,
  comment: {
    commentId: 'comment-2',
    authorUserId: OTHER_USER_ID,
    deleted: false,
  },
} as const;

export const DELETED_OWN_COMMENT = {
  ...POST_EVERYONE,
  comment: {
    commentId: 'comment-3',
    authorUserId: ACTOR_USER_ID,
    deleted: true,
  },
} as const;

export const COMMENT_ON_DELETED_POST = {
  ...DELETED_POST,
  comment: {
    commentId: 'comment-4',
    authorUserId: ACTOR_USER_ID,
    deleted: false,
  },
} as const;

export const UNUSABLE_POST_COMMENTS = [
  ...UNUSABLE_POSTS,
  POST_EVERYONE,
  { ...POST_EVERYONE, comment: null },
  { ...POST_EVERYONE, comment: { commentId: '', authorUserId: ACTOR_USER_ID, deleted: false } },
  { ...POST_EVERYONE, comment: { commentId: 'c1', authorUserId: '', deleted: false } },
  { ...POST_EVERYONE, comment: { commentId: 'c1', authorUserId: ACTOR_USER_ID } },
  { ...POST_EVERYONE, comment: { commentId: 'c1', authorUserId: ACTOR_USER_ID, deleted: 'no' } },
] as const;

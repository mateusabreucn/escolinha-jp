import { describe, expect, it } from 'vitest';
import {
  postReaches,
  type FeedActor,
  type PostAudienceInput,
  type PostTarget,
} from './audience.js';

const GROUP_A = 'group-a';
const GROUP_B = 'group-b';
const ATHLETE_1 = 'athlete-1';
const ATHLETE_2 = 'athlete-2';
const AUTHOR_ID = 'user-author';

function makeActor(overrides: Partial<FeedActor> = {}): FeedActor {
  return {
    userId: 'user-default',
    roles: [],
    athleteIds: [],
    linkedAthleteIds: [],
    athleteGroupIds: [],
    coachedGroupIds: [],
    coachedAthleteIds: [],
    ...overrides,
  };
}

function makePost(
  targets: readonly PostTarget[],
  overrides: Partial<PostAudienceInput> = {},
): PostAudienceInput {
  return {
    authorUserId: AUTHOR_ID,
    deletedAt: null,
    targets,
    ...overrides,
  };
}

const ACTORS = {
  admin: makeActor({ userId: 'user-admin', roles: ['admin'] }),
  management: makeActor({ userId: 'user-management', roles: ['management'] }),
  author: makeActor({ userId: AUTHOR_ID, roles: ['coach'] }),
  coachInGroup: makeActor({
    userId: 'user-coach-in',
    roles: ['coach'],
    coachedGroupIds: [GROUP_A],
    coachedAthleteIds: [ATHLETE_1],
  }),
  coachOutOfGroup: makeActor({
    userId: 'user-coach-out',
    roles: ['coach'],
    coachedGroupIds: [GROUP_B],
    coachedAthleteIds: [ATHLETE_2],
  }),
  exCoach: makeActor({
    userId: 'user-ex-coach',
    roles: [],
    coachedGroupIds: [GROUP_A],
    coachedAthleteIds: [ATHLETE_1],
  }),
  athleteInGroup: makeActor({
    userId: 'user-athlete-1',
    athleteIds: [ATHLETE_1],
    athleteGroupIds: [GROUP_A],
  }),
  otherAthlete: makeActor({
    userId: 'user-athlete-2',
    athleteIds: [ATHLETE_2],
    athleteGroupIds: [GROUP_B],
  }),
  guardianOfMember: makeActor({
    userId: 'user-guardian-1',
    linkedAthleteIds: [ATHLETE_1],
    athleteGroupIds: [GROUP_A],
  }),
  guardianOfOther: makeActor({
    userId: 'user-guardian-2',
    linkedAthleteIds: [ATHLETE_2],
    athleteGroupIds: [GROUP_B],
  }),
  inactiveAthlete: makeActor({
    userId: 'user-inactive-athlete',
    athleteIds: [],
    athleteGroupIds: [],
  }),
  deletedPerson: makeActor({
    userId: 'user-deleted',
    personDeleted: true,
    athleteIds: [ATHLETE_1],
    linkedAthleteIds: [ATHLETE_1],
    athleteGroupIds: [GROUP_A],
  }),
} as const;

type ActorKey = keyof typeof ACTORS;

const TARGET_CASES: readonly {
  name: string;
  targets: readonly PostTarget[];
  expected: Record<ActorKey, boolean>;
}[] = [
  {
    name: 'everyone',
    targets: [{ kind: 'everyone' }],
    expected: {
      admin: true,
      management: true,
      author: true,
      coachInGroup: true,
      coachOutOfGroup: true,
      exCoach: true,
      athleteInGroup: true,
      otherAthlete: true,
      guardianOfMember: true,
      guardianOfOther: true,
      inactiveAthlete: true,
      deletedPerson: true,
    },
  },
  {
    name: 'role coach',
    targets: [{ kind: 'role', role: 'coach' }],
    expected: {
      admin: true,
      management: true,
      author: true,
      coachInGroup: true,
      coachOutOfGroup: true,
      exCoach: false,
      athleteInGroup: false,
      otherAthlete: false,
      guardianOfMember: false,
      guardianOfOther: false,
      inactiveAthlete: false,
      deletedPerson: false,
    },
  },
  {
    name: 'role athlete',
    targets: [{ kind: 'role', role: 'athlete' }],
    expected: {
      admin: true,
      management: true,
      author: true,
      coachInGroup: false,
      coachOutOfGroup: false,
      exCoach: false,
      athleteInGroup: true,
      otherAthlete: true,
      guardianOfMember: false,
      guardianOfOther: false,
      inactiveAthlete: false,
      deletedPerson: false,
    },
  },
  {
    name: 'role guardian',
    targets: [{ kind: 'role', role: 'guardian' }],
    expected: {
      admin: true,
      management: true,
      author: true,
      coachInGroup: false,
      coachOutOfGroup: false,
      exCoach: false,
      athleteInGroup: false,
      otherAthlete: false,
      guardianOfMember: true,
      guardianOfOther: true,
      inactiveAthlete: false,
      deletedPerson: false,
    },
  },
  {
    name: 'group A',
    targets: [{ kind: 'group', groupId: GROUP_A }],
    expected: {
      admin: true,
      management: true,
      author: true,
      coachInGroup: true,
      coachOutOfGroup: false,
      exCoach: false,
      athleteInGroup: true,
      otherAthlete: false,
      guardianOfMember: true,
      guardianOfOther: false,
      inactiveAthlete: false,
      deletedPerson: false,
    },
  },
  {
    name: 'athlete 1',
    targets: [{ kind: 'athlete', athleteId: ATHLETE_1 }],
    expected: {
      admin: true,
      management: true,
      author: true,
      coachInGroup: true,
      coachOutOfGroup: false,
      exCoach: false,
      athleteInGroup: true,
      otherAthlete: false,
      guardianOfMember: true,
      guardianOfOther: false,
      inactiveAthlete: false,
      deletedPerson: false,
    },
  },
];

describe('postReaches (M8-D8)', () => {
  const matrixRows = TARGET_CASES.flatMap(({ name, targets, expected }) =>
    (Object.keys(ACTORS) as ActorKey[]).map((actorKey) => ({
      targetName: name,
      targets,
      actorKey,
      actor: ACTORS[actorKey],
      want: expected[actorKey],
    })),
  );

  it.each(matrixRows)(
    'target "$targetName" × actor "$actorKey" -> $want',
    ({ targets, actor, want }) => {
      expect(postReaches(actor, makePost(targets))).toBe(want);
    },
  );

  it('denies every actor when the post is soft-deleted, including staff and the author', () => {
    const deleted = makePost([{ kind: 'everyone' }], {
      deletedAt: new Date('2026-12-09T12:00:00Z'),
    });
    for (const actor of Object.values(ACTORS)) {
      expect(postReaches(actor, deleted)).toBe(false);
    }
  });

  it('reaches the union of multiple targets', () => {
    const post = makePost([
      { kind: 'group', groupId: GROUP_A },
      { kind: 'athlete', athleteId: ATHLETE_2 },
    ]);
    expect(postReaches(ACTORS.athleteInGroup, post)).toBe(true);
    expect(postReaches(ACTORS.otherAthlete, post)).toBe(true);
    expect(postReaches(ACTORS.guardianOfOther, post)).toBe(true);
    expect(postReaches(ACTORS.inactiveAthlete, post)).toBe(false);
  });

  it('denies non-staff non-author when targets are empty', () => {
    const post = makePost([]);
    expect(postReaches(ACTORS.admin, post)).toBe(true);
    expect(postReaches(ACTORS.management, post)).toBe(true);
    expect(postReaches(ACTORS.author, post)).toBe(true);
    expect(postReaches(ACTORS.athleteInGroup, post)).toBe(false);
  });
});

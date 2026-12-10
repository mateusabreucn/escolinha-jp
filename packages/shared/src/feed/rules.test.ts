import { describe, expect, it } from 'vitest';
import type { Actor } from '../permissions/types.js';
import type { FeedActor, PostTarget } from './audience.js';
import {
  canVote,
  coachTargetsAllowed,
  isEveryoneOnly,
  pinnedOrder,
  pollIsOpen,
  postPublicAllowedForActor,
  voteIsValid,
} from './rules.js';

const GROUP_A = '11111111-1111-4111-8111-111111111111';
const GROUP_B = '22222222-2222-4222-8222-222222222222';
const ATHLETE_1 = '33333333-3333-4333-8333-333333333333';
const ATHLETE_2 = '44444444-4444-4444-8444-444444444444';

describe('coachTargetsAllowed (M8-D3)', () => {
  const scope = { coachedGroupIds: [GROUP_A], coachedAthleteIds: [ATHLETE_1] };

  it.each<[string, PostTarget[], boolean]>([
    ['own group', [{ kind: 'group', groupId: GROUP_A }], true],
    ['own athlete', [{ kind: 'athlete', athleteId: ATHLETE_1 }], true],
    [
      'own group and own athlete',
      [
        { kind: 'group', groupId: GROUP_A },
        { kind: 'athlete', athleteId: ATHLETE_1 },
      ],
      true,
    ],
    ['other group', [{ kind: 'group', groupId: GROUP_B }], false],
    ['other athlete', [{ kind: 'athlete', athleteId: ATHLETE_2 }], false],
    [
      'mix of own and other group',
      [
        { kind: 'group', groupId: GROUP_A },
        { kind: 'group', groupId: GROUP_B },
      ],
      false,
    ],
    ['everyone', [{ kind: 'everyone' }], false],
    ['role coach', [{ kind: 'role', role: 'coach' }], false],
    ['role athlete', [{ kind: 'role', role: 'athlete' }], false],
    ['role guardian', [{ kind: 'role', role: 'guardian' }], false],
    ['empty targets', [], false],
  ])('%s -> %s', (_label, targets, expected) => {
    expect(coachTargetsAllowed(targets, scope)).toBe(expected);
  });
});

describe('isEveryoneOnly and postPublicAllowedForActor (M8-D7)', () => {
  it('checks whether targets contain only everyone', () => {
    expect(isEveryoneOnly([{ kind: 'everyone' }])).toBe(true);
    expect(isEveryoneOnly([])).toBe(false);
    expect(isEveryoneOnly([{ kind: 'role', role: 'athlete' }])).toBe(false);
    expect(isEveryoneOnly([{ kind: 'everyone' }, { kind: 'group', groupId: GROUP_A }])).toBe(false);
  });

  it('allows public posts only for management and admin', () => {
    expect(postPublicAllowedForActor({ roles: ['admin'] })).toBe(true);
    expect(postPublicAllowedForActor({ roles: ['management'] })).toBe(true);
    expect(postPublicAllowedForActor({ roles: ['management', 'coach'] })).toBe(true);
    expect(postPublicAllowedForActor({ roles: ['coach'] })).toBe(false);
    expect(postPublicAllowedForActor({ roles: [] })).toBe(false);
  });
});

describe('canVote (M8-D11)', () => {
  const baseFeedActor: FeedActor = {
    userId: 'u-1',
    roles: [],
    athleteIds: [],
    linkedAthleteIds: [],
    athleteGroupIds: [],
    coachedGroupIds: [],
    coachedAthleteIds: [],
  };

  it.each<[string, FeedActor, boolean]>([
    ['admin only', { ...baseFeedActor, roles: ['admin'] }, false],
    ['management only', { ...baseFeedActor, roles: ['management'] }, false],
    ['admin + management only', { ...baseFeedActor, roles: ['admin', 'management'] }, false],
    ['coach only', { ...baseFeedActor, roles: ['coach'] }, true],
    ['management + coach', { ...baseFeedActor, roles: ['management', 'coach'] }, true],
    ['athlete', { ...baseFeedActor, athleteIds: [ATHLETE_1] }, true],
    ['guardian', { ...baseFeedActor, linkedAthleteIds: [ATHLETE_1] }, true],
    [
      'admin + guardian',
      { ...baseFeedActor, roles: ['admin'], linkedAthleteIds: [ATHLETE_1] },
      true,
    ],
    ['inactive athlete (empty ids)', baseFeedActor, false],
    [
      'deleted person with athlete ids',
      { ...baseFeedActor, personDeleted: true, athleteIds: [ATHLETE_1] },
      false,
    ],
  ])('FeedActor: %s -> %s', (_label, actor, expected) => {
    expect(canVote(actor)).toBe(expected);
  });

  it('also accepts the shared Actor shape', () => {
    const managementOnly: Actor = {
      userId: 'u-m',
      personId: 'p-m',
      roles: ['management'],
      derived: { athleteIds: [], guardianOfAthleteIds: [] },
    };
    const guardian: Actor = {
      userId: 'u-g',
      personId: 'p-g',
      roles: [],
      derived: { athleteIds: [], guardianOfAthleteIds: [ATHLETE_1] },
    };
    expect(canVote(managementOnly)).toBe(false);
    expect(canVote(guardian)).toBe(true);
  });
});

describe('pollIsOpen (M8-D11)', () => {
  const now = new Date('2026-12-10T12:00:00Z');

  it('is open when no close time is set and not closed manually', () => {
    expect(
      pollIsOpen({ type: 'poll', deletedAt: null, pollClosesAt: null, pollClosedAt: null }, now),
    ).toBe(true);
  });

  it('is open when pollClosesAt is strictly in the future', () => {
    expect(
      pollIsOpen(
        {
          type: 'poll',
          deletedAt: null,
          pollClosesAt: '2026-12-10T12:00:01Z',
          pollClosedAt: null,
        },
        now,
      ),
    ).toBe(true);
  });

  it('is closed at or after pollClosesAt', () => {
    expect(pollIsOpen({ pollClosesAt: '2026-12-10T12:00:00Z', pollClosedAt: null }, now)).toBe(
      false,
    );
    expect(pollIsOpen({ pollClosesAt: '2026-12-10T11:59:59Z', pollClosedAt: null }, now)).toBe(
      false,
    );
  });

  it('is closed when pollClosedAt is set even if pollClosesAt is in the future', () => {
    expect(
      pollIsOpen(
        {
          pollClosesAt: '2026-12-11T12:00:00Z',
          pollClosedAt: '2026-12-10T11:00:00Z',
        },
        now,
      ),
    ).toBe(false);
  });

  it('is closed for non-poll or deleted posts', () => {
    expect(
      pollIsOpen({ type: 'notice', deletedAt: null, pollClosesAt: null, pollClosedAt: null }, now),
    ).toBe(false);
    expect(
      pollIsOpen(
        {
          type: 'poll',
          deletedAt: '2026-12-10T10:00:00Z',
          pollClosesAt: null,
          pollClosedAt: null,
        },
        now,
      ),
    ).toBe(false);
  });
});

describe('pinnedOrder (M8-D4)', () => {
  it('sorts pinned posts first (newest pin first), then unpinned posts (newest createdAt first)', () => {
    const posts = [
      { id: 'old-unpinned', pinnedAt: null, createdAt: '2026-12-01T10:00:00Z' },
      { id: 'pin-older', pinnedAt: '2026-12-05T10:00:00Z', createdAt: '2026-12-04T10:00:00Z' },
      { id: 'new-unpinned', pinnedAt: null, createdAt: '2026-12-09T10:00:00Z' },
      { id: 'pin-newer', pinnedAt: '2026-12-08T10:00:00Z', createdAt: '2026-12-02T10:00:00Z' },
    ];
    const sorted = [...posts].sort(pinnedOrder);
    expect(sorted.map((p) => p.id)).toEqual([
      'pin-newer',
      'pin-older',
      'new-unpinned',
      'old-unpinned',
    ]);
  });

  it('breaks equal pinnedAt ties by createdAt desc and then id asc', () => {
    const posts = [
      { id: 'b', pinnedAt: '2026-12-08T10:00:00Z', createdAt: '2026-12-02T10:00:00Z' },
      { id: 'a', pinnedAt: '2026-12-08T10:00:00Z', createdAt: '2026-12-02T10:00:00Z' },
      { id: 'c', pinnedAt: '2026-12-08T10:00:00Z', createdAt: '2026-12-03T10:00:00Z' },
    ];
    expect([...posts].sort(pinnedOrder).map((p) => p.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('voteIsValid (M8-D11)', () => {
  const validOptionIds = ['opt-1', 'opt-2', 'opt-3'];

  it('requires exactly one valid option for single-choice polls', () => {
    expect(voteIsValid(['opt-1'], { pollMultiple: false, validOptionIds })).toBe(true);
    expect(voteIsValid([], { pollMultiple: false, validOptionIds })).toBe(false);
    expect(voteIsValid(['opt-1', 'opt-2'], { pollMultiple: false, validOptionIds })).toBe(false);
    expect(voteIsValid(['opt-unknown'], { pollMultiple: false, validOptionIds })).toBe(false);
  });

  it('accepts 1 to 10 distinct valid options for multiple-choice polls', () => {
    expect(voteIsValid(['opt-1', 'opt-3'], { pollMultiple: true, validOptionIds })).toBe(true);
    expect(voteIsValid(['opt-1', 'opt-1'], { pollMultiple: true, validOptionIds })).toBe(false);
    expect(voteIsValid(['opt-1', 'opt-unknown'], { pollMultiple: true, validOptionIds })).toBe(
      false,
    );
    expect(voteIsValid([], { pollMultiple: true, validOptionIds })).toBe(false);
  });
});

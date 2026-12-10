import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  COACHES,
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  STAFF,
  STAFF_AND_COACHES,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import {
  ACTIVE_FAMILY_SCOPE,
  DELETED_POST,
  M8_COMBINED_ACTORS,
  OWN_POST,
  POST_EVERYONE,
  POST_FOR_ATHLETE_1,
  POST_FOR_ATHLETE_2,
  UNUSABLE_POSTS,
} from '../testing/m8-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

// Coaches, athletes and guardians vote; management-only, admin-only, ex-coach and no-role do not.
const VOTERS_ON_EVERYONE: readonly MatrixRole[] = [
  ...COACHES,
  'athlete self',
  'another athlete',
  'guardian of',
  'guardian of another athlete',
];

const VOTERS_ON_ATHLETE_1: readonly MatrixRole[] = [
  'coach of athlete',
  'athlete self',
  'guardian of',
];

describe('pollVotes policy (M8 §4.1)', () => {
  // pollVotes.cast: management-only and admin-only cannot vote (M8-D11).
  it.each(matrixRows({ 'pollVotes.cast': VOTERS_ON_EVERYONE }))(
    '$role → $action on an open poll aimed at everyone: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, {
          ...POST_EVERYONE,
          pollOpen: true,
          scope: ACTIVE_FAMILY_SCOPE,
        }),
      ).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'pollVotes.cast': VOTERS_ON_ATHLETE_1 }))(
    '$role → $action on an open poll aimed at athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, {
          ...POST_FOR_ATHLETE_1,
          pollOpen: true,
          scope: ACTIVE_FAMILY_SCOPE,
        }),
      ).toBe(allowed);
    },
  );

  it('allows management or admin to vote when they also hold coach, athlete or guardian', () => {
    const openPoll = { ...POST_EVERYONE, pollOpen: true, scope: ACTIVE_FAMILY_SCOPE };
    expect(check(M8_COMBINED_ACTORS.managementAndCoach, 'pollVotes.cast', openPoll)).toBe(true);
    expect(check(M8_COMBINED_ACTORS.managementAndAthlete, 'pollVotes.cast', openPoll)).toBe(true);
    expect(check(M8_COMBINED_ACTORS.managementAndGuardian, 'pollVotes.cast', openPoll)).toBe(true);
    expect(check(M8_COMBINED_ACTORS.adminAndCoach, 'pollVotes.cast', openPoll)).toBe(true);
    expect(check(M8_COMBINED_ACTORS.adminAndGuardian, 'pollVotes.cast', openPoll)).toBe(true);
  });

  it('denies casting a vote when the poll is closed or deleted', () => {
    for (const role of MATRIX_ROLES) {
      expect(
        check(MATRIX_ACTORS[role], 'pollVotes.cast', { ...POST_EVERYONE, pollOpen: false }),
      ).toBe(false);
      expect(
        check(MATRIX_ACTORS[role], 'pollVotes.cast', { ...DELETED_POST, pollOpen: true }),
      ).toBe(false);
    }
  });

  it('fails closed for pollVotes.cast when scope or activeAthleteIds / activeLinkedAthleteIds are omitted', () => {
    const openNoScope = { ...POST_EVERYONE, pollOpen: true };
    const openEmptyScope = { ...POST_EVERYONE, pollOpen: true, scope: {} };

    expect(check(MATRIX_ACTORS['athlete self'], 'pollVotes.cast', openNoScope)).toBe(false);
    expect(check(MATRIX_ACTORS['guardian of'], 'pollVotes.cast', openNoScope)).toBe(false);
    expect(check(MATRIX_ACTORS['athlete self'], 'pollVotes.cast', openEmptyScope)).toBe(false);
    expect(check(MATRIX_ACTORS['guardian of'], 'pollVotes.cast', openEmptyScope)).toBe(false);
    // Spoofed activeAthleteIds not in actor.derived.athleteIds must never allow voting.
    expect(
      check(MATRIX_ACTORS['no role'], 'pollVotes.cast', {
        ...POST_EVERYONE,
        pollOpen: true,
        scope: { activeAthleteIds: ['athlete-1'] },
      }),
    ).toBe(false);
  });

  it('denies casting a vote for an inactive athlete or soft-deleted person', () => {
    expect(
      check(MATRIX_ACTORS['athlete self'], 'pollVotes.cast', {
        ...POST_EVERYONE,
        pollOpen: true,
        scope: { activeAthleteIds: [] },
      }),
    ).toBe(false);
    expect(
      check(MATRIX_ACTORS['guardian of'], 'pollVotes.cast', {
        ...POST_EVERYONE,
        pollOpen: true,
        scope: { personDeleted: true },
      }),
    ).toBe(false);
  });

  // pollVotes.readResults: staff always; coach author always; voter after voting; everyone reaching after close.
  it.each(matrixRows({ 'pollVotes.readResults': STAFF }))(
    "$role → $action on another author's open poll before voting: $allowed",
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, {
          ...POST_EVERYONE,
          pollOpen: true,
          actorHasVoted: false,
        }),
      ).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'pollVotes.readResults': STAFF_AND_COACHES }))(
    '$role → $action on own open poll before voting: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, {
          ...OWN_POST,
          pollOpen: true,
          actorHasVoted: false,
        }),
      ).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'pollVotes.readResults': MATRIX_ROLES }))(
    '$role → $action on an open poll aimed at everyone after voting: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, {
          ...POST_EVERYONE,
          pollOpen: true,
          actorHasVoted: true,
        }),
      ).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'pollVotes.readResults': MATRIX_ROLES }))(
    '$role → $action on a closed poll aimed at everyone without voting: $allowed',
    ({ role, action, allowed }) => {
      expect(
        check(MATRIX_ACTORS[role], action, {
          ...POST_EVERYONE,
          pollOpen: false,
          actorHasVoted: false,
        }),
      ).toBe(allowed);
    },
  );

  it('denies readResults on an unreachable poll even when closed or voted', () => {
    expect(
      check(MATRIX_ACTORS['guardian of'], 'pollVotes.readResults', {
        ...POST_FOR_ATHLETE_2,
        pollOpen: false,
        actorHasVoted: true,
      }),
    ).toBe(false);
  });

  // pollVotes.readVoters: management/admin on any post; coach on own post only; NEVER athlete or guardian.
  it.each(matrixRows({ 'pollVotes.readVoters': STAFF }))(
    "$role → $action on another author's poll: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, POST_EVERYONE)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'pollVotes.readVoters': STAFF_AND_COACHES }))(
    '$role → $action on own poll: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OWN_POST)).toBe(allowed);
    },
  );

  it('never allows an athlete or guardian to readVoters, even on a post with matching authorUserId', () => {
    expect(check(MATRIX_ACTORS['athlete self'], 'pollVotes.readVoters', OWN_POST)).toBe(false);
    expect(check(MATRIX_ACTORS['guardian of'], 'pollVotes.readVoters', OWN_POST)).toBe(false);
    expect(check(MATRIX_ACTORS['ex-coach of athlete'], 'pollVotes.readVoters', OWN_POST)).toBe(
      false,
    );
  });

  it('denies readResults and readVoters on a deleted poll, admin included', () => {
    for (const role of MATRIX_ROLES) {
      expect(
        check(MATRIX_ACTORS[role], 'pollVotes.readResults', {
          ...DELETED_POST,
          pollOpen: false,
          actorHasVoted: true,
        }),
      ).toBe(false);
      expect(check(MATRIX_ACTORS[role], 'pollVotes.readVoters', DELETED_POST)).toBe(false);
    }
  });

  it('denies all actions, admin included, on unusable refs', () => {
    for (const post of UNUSABLE_POSTS) {
      expect(check(MATRIX_ACTORS.admin, 'pollVotes.cast', post)).toBe(false);
      expect(check(MATRIX_ACTORS.admin, 'pollVotes.readResults', post)).toBe(false);
      expect(check(MATRIX_ACTORS.admin, 'pollVotes.readVoters', post)).toBe(false);
    }
    expect(
      check(MATRIX_ACTORS.coach, 'pollVotes.cast', { ...POST_EVERYONE, pollOpen: 'yes' }),
    ).toBe(false);
    expect(
      check(MATRIX_ACTORS.admin, 'pollVotes.readResults', {
        ...POST_EVERYONE,
        pollOpen: true,
        actorHasVoted: 'yes',
      }),
    ).toBe(false);
  });
});

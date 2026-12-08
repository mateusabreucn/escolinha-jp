import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import {
  COMBINED_ACTORS,
  PARTICIPATION,
  PARTICIPATION_OF_OTHER_ATHLETE,
  UNUSABLE_PARTICIPATIONS,
} from '../testing/m7-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

// M7 spec §4.1 and M7-D11, written out per cell. Coaches never touch authorizations.
const STAFF: readonly MatrixRole[] = ['admin', 'management'];

describe('travelAuthorizations policy (M7 §4.1)', () => {
  // Denied cases of the issue: the athlete uploading (any age), any coach.
  it.each(matrixRows({ 'travelAuthorizations.upload': [...STAFF, 'guardian of'] }))(
    "$role → $action on athlete-1's participation: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, PARTICIPATION)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'travelAuthorizations.read': [...STAFF, 'athlete self', 'guardian of'] }))(
    "$role → $action on athlete-1's participation: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, PARTICIPATION)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'travelAuthorizations.review': STAFF }))(
    "$role → $action on athlete-1's participation: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, PARTICIPATION)).toBe(allowed);
    },
  );

  // The queue of every pending authorization (M7 §5): no resource, management and admin only.
  it.each(matrixRows({ 'travelAuthorizations.reviewQueue': STAFF }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  it('denies every action, admin included, on an unusable participation', () => {
    for (const participation of UNUSABLE_PARTICIPATIONS) {
      for (const role of MATRIX_ROLES) {
        for (const action of [
          'travelAuthorizations.upload',
          'travelAuthorizations.read',
          'travelAuthorizations.review',
        ]) {
          expect(check(MATRIX_ACTORS[role], action, participation)).toBe(false);
        }
      }
    }
  });

  it('never lets an athlete upload their own, even when they also coach; they still read it', () => {
    const actor = COMBINED_ACTORS.athleteAndCoach;
    expect(check(actor, 'travelAuthorizations.upload', PARTICIPATION)).toBe(false);
    expect(check(actor, 'travelAuthorizations.read', PARTICIPATION)).toBe(true);
    expect(check(actor, 'travelAuthorizations.read', PARTICIPATION_OF_OTHER_ATHLETE)).toBe(false);
  });

  it('lets an athlete who is also management upload as management', () => {
    expect(
      check(COMBINED_ACTORS.athleteAndManagement, 'travelAuthorizations.upload', PARTICIPATION),
    ).toBe(true);
  });

  it("gives a coach who is a guardian the guardian's rights on that athlete only", () => {
    const actor = COMBINED_ACTORS.coachAndGuardianOfOther;
    expect(check(actor, 'travelAuthorizations.upload', PARTICIPATION_OF_OTHER_ATHLETE)).toBe(true);
    expect(check(actor, 'travelAuthorizations.read', PARTICIPATION_OF_OTHER_ATHLETE)).toBe(true);
    expect(check(actor, 'travelAuthorizations.upload', PARTICIPATION)).toBe(false);
    expect(check(actor, 'travelAuthorizations.read', PARTICIPATION)).toBe(false);
    expect(check(actor, 'travelAuthorizations.review', PARTICIPATION_OF_OTHER_ATHLETE)).toBe(false);
  });

  it('lets an athlete who is also a guardian upload for the linked athlete, not for themself', () => {
    const actor = COMBINED_ACTORS.athleteAndGuardianOfAthlete;
    expect(check(actor, 'travelAuthorizations.upload', PARTICIPATION)).toBe(true);
    expect(check(actor, 'travelAuthorizations.upload', PARTICIPATION_OF_OTHER_ATHLETE)).toBe(false);
    expect(check(actor, 'travelAuthorizations.read', PARTICIPATION_OF_OTHER_ATHLETE)).toBe(true);
  });
});

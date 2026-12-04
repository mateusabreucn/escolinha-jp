import { describe, expect, it } from 'vitest';
import { JUSTIFICATION_STATUSES } from '../../attendance/labels.js';
import { justificationSubmitOutcome } from '../attendance-access.js';
import { can } from '../can.js';
import {
  ACTOR_USER_ID,
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  STAFF,
  STAFF_FAMILY_AND_COACH,
  TARGET_ATHLETE,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import { GARBAGE } from '../testing/m5-resources.js';
import { justification, OWN_PENDING_JUSTIFICATION } from '../testing/m6-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;
const outcome = justificationSubmitOutcome as (actor: Actor, athlete?: unknown) => string;

/** Who decides, and whose submission is accepted at once: staff and a coach of the athlete. */
const DECIDERS: readonly MatrixRole[] = [...STAFF, 'coach of athlete'];

/** Actors holding two relations to athlete-1 at once, for the edges of M6-D14. */
const withRelations = (roles: Actor['roles'], derived: Partial<Actor['derived']>): Actor => ({
  userId: ACTOR_USER_ID,
  personId: 'person-1',
  roles,
  derived: { athleteIds: [], guardianOfAthleteIds: [], ...derived },
});
const COACH_AND_GUARDIAN = withRelations(['coach'], {
  guardianOfAthleteIds: ['athlete-1'],
  coachedAthleteIds: ['athlete-1'],
});
const COACH_OF_THEMSELF = withRelations(['coach'], {
  athleteIds: ['athlete-1'],
  coachedAthleteIds: ['athlete-1'],
});
const GUARDIAN_COACHING_ANOTHER = withRelations(['coach'], {
  guardianOfAthleteIds: ['athlete-1'],
  coachedAthleteIds: ['athlete-2'],
});
const GUARDIAN_EX_COACH = withRelations([], {
  guardianOfAthleteIds: ['athlete-1'],
  coachedAthleteIds: ['athlete-1'],
});

describe('attendanceJustifications policy: submit', () => {
  // M6-D14: the athlete, a linked guardian, a coach of the athlete, management or admin.
  it.each(matrixRows({ 'attendanceJustifications.submit': STAFF_FAMILY_AND_COACH }))(
    '$role → $action for athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, TARGET_ATHLETE)).toBe(allowed);
    },
  );

  // M6-D14: a submission by a decider is accepted at once; by family it waits as pending.
  it.each(MATRIX_ROLES)('%s → the submission outcome for athlete-1', (role) => {
    const expected = DECIDERS.includes(role)
      ? 'accepted'
      : STAFF_FAMILY_AND_COACH.includes(role)
        ? 'pending'
        : 'denied';
    expect(outcome(MATRIX_ACTORS[role], TARGET_ATHLETE)).toBe(expected);
  });

  it('agrees with can(): denied exactly when submit is refused', () => {
    for (const role of MATRIX_ROLES) {
      const allowed = check(MATRIX_ACTORS[role], 'attendanceJustifications.submit', TARGET_ATHLETE);
      expect(outcome(MATRIX_ACTORS[role], TARGET_ATHLETE) !== 'denied').toBe(allowed);
    }
  });

  // The matrix as written: coaching the athlete wins over the family relation.
  it('accepts at once a submission by a coach who is also the guardian or the athlete', () => {
    expect(outcome(COACH_AND_GUARDIAN, TARGET_ATHLETE)).toBe('accepted');
    expect(outcome(COACH_OF_THEMSELF, TARGET_ATHLETE)).toBe('accepted');
  });

  it('keeps pending a guardian whose coaching is of another athlete or ended', () => {
    expect(outcome(GUARDIAN_COACHING_ANOTHER, TARGET_ATHLETE)).toBe('pending');
    expect(outcome(GUARDIAN_EX_COACH, TARGET_ATHLETE)).toBe('pending');
  });

  it('denies submitting, admin included, for an unusable athlete', () => {
    for (const resource of [...GARBAGE, { athleteId: '' }]) {
      expect(outcome(MATRIX_ACTORS.admin, resource)).toBe('denied');
      for (const role of MATRIX_ROLES) {
        expect(check(MATRIX_ACTORS[role], 'attendanceJustifications.submit', resource)).toBe(false);
      }
    }
  });
});

describe('attendanceJustifications policy: read', () => {
  // M6-D19: the health tier list (the reason and the file follow it).
  it.each(matrixRows({ 'attendanceJustifications.read': STAFF_FAMILY_AND_COACH }))(
    '$role → $action for athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, TARGET_ATHLETE)).toBe(allowed);
    },
  );

  it('reads a loaded justification with the same rule as its athlete', () => {
    for (const role of MATRIX_ROLES) {
      expect(
        check(MATRIX_ACTORS[role], 'attendanceJustifications.read', justification('accepted')),
      ).toBe(STAFF_FAMILY_AND_COACH.includes(role));
    }
  });
});

describe('attendanceJustifications policy: decide', () => {
  // M6-D14: pending, and accepted or refused again (whether its months are open is the service's).
  for (const status of ['pending', 'accepted', 'refused'] as const) {
    it.each(matrixRows({ 'attendanceJustifications.decide': DECIDERS }))(
      `$role → $action on a ${status} one: $allowed`,
      ({ role, action, allowed }) => {
        expect(check(MATRIX_ACTORS[role], action, justification(status))).toBe(allowed);
      },
    );
  }

  it('lets a coach who is also the guardian decide (the matrix as written)', () => {
    expect(
      check(COACH_AND_GUARDIAN, 'attendanceJustifications.decide', justification('pending')),
    ).toBe(true);
    expect(
      check(COACH_OF_THEMSELF, 'attendanceJustifications.decide', justification('pending')),
    ).toBe(true);
    expect(
      check(GUARDIAN_COACHING_ANOTHER, 'attendanceJustifications.decide', justification('pending')),
    ).toBe(false);
  });

  it('denies deciding a cancelled one, admin included', () => {
    for (const role of MATRIX_ROLES) {
      expect(
        check(MATRIX_ACTORS[role], 'attendanceJustifications.decide', justification('cancelled')),
      ).toBe(false);
    }
  });
});

describe('attendanceJustifications policy: cancel', () => {
  // Only the submitter, only while pending, and only while they still reach the athlete.
  it.each(matrixRows({ 'attendanceJustifications.cancel': STAFF_FAMILY_AND_COACH }))(
    '$role → $action on a pending one they submitted: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OWN_PENDING_JUSTIFICATION)).toBe(allowed);
    },
  );

  it.each(MATRIX_ROLES)("%s → cannot cancel someone else's pending one", (role) => {
    expect(
      check(MATRIX_ACTORS[role], 'attendanceJustifications.cancel', justification('pending')),
    ).toBe(false);
  });

  it.each(JUSTIFICATION_STATUSES.filter((status) => status !== 'pending'))(
    'denies cancelling their own %s one, admin included',
    (status) => {
      for (const role of MATRIX_ROLES) {
        expect(
          check(
            MATRIX_ACTORS[role],
            'attendanceJustifications.cancel',
            justification(status, ACTOR_USER_ID),
          ),
        ).toBe(false);
      }
    },
  );

  it('denies an unlinked guardian and an ex-coach their own pending submission', () => {
    // Same user as the submitter, but no longer linked to or coaching athlete-1.
    expect(
      check(
        MATRIX_ACTORS['guardian of another athlete'],
        'attendanceJustifications.cancel',
        OWN_PENDING_JUSTIFICATION,
      ),
    ).toBe(false);
    expect(
      check(
        MATRIX_ACTORS['ex-coach of athlete'],
        'attendanceJustifications.cancel',
        OWN_PENDING_JUSTIFICATION,
      ),
    ).toBe(false);
  });
});

describe('attendanceJustifications policy: unusable references', () => {
  const unusable = [
    ...GARBAGE,
    { ...OWN_PENDING_JUSTIFICATION, justificationId: '' },
    { ...OWN_PENDING_JUSTIFICATION, athleteId: '' },
    { ...OWN_PENDING_JUSTIFICATION, submittedBy: '' },
    { ...OWN_PENDING_JUSTIFICATION, submittedBy: undefined },
    { ...OWN_PENDING_JUSTIFICATION, status: undefined },
    { ...OWN_PENDING_JUSTIFICATION, status: 'archived' },
    { ...OWN_PENDING_JUSTIFICATION, status: 'PENDING' },
  ];

  it.each(['attendanceJustifications.decide', 'attendanceJustifications.cancel'])(
    'denies %s for everyone, admin included',
    (action) => {
      for (const resource of unusable) {
        for (const role of MATRIX_ROLES) {
          expect(check(MATRIX_ACTORS[role], action, resource)).toBe(false);
        }
      }
    },
  );

  it('denies read for everyone on a missing or empty athlete', () => {
    for (const resource of [...GARBAGE, { athleteId: '' }]) {
      for (const role of MATRIX_ROLES) {
        expect(check(MATRIX_ACTORS[role], 'attendanceJustifications.read', resource)).toBe(false);
      }
    }
  });
});

import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  COACHES,
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  STAFF,
  STAFF_AND_COACHES,
  STAFF_FAMILY_AND_COACH,
  TARGET_ATHLETE,
} from '../testing/matrix-actors.js';
import { GARBAGE } from '../testing/m5-resources.js';
import {
  SESSION_OF_COACHED_GROUP,
  SESSION_OF_OTHER_GROUP,
  SESSION_OF_OTHERS_INDIVIDUAL,
  SESSION_OF_OWN_INDIVIDUAL,
  UNUSABLE_ASSIGNMENTS,
} from '../testing/m6-resources.js';
import { COMBINED_ACTORS, EVENT_DAY, EVENT_SESSION } from '../testing/m7-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

const SESSION_ACTIONS = ['attendance.mark', 'attendance.manageAthletes', 'attendance.read'];
const ALL_ROLES = MATRIX_ROLES;

/** One case per session: who manages its assignment (M6-D3 = M5-D8 as amended by DEV-184). */
const SESSION_CASES = [
  // Every actor with the stored coach role is user-1, a coach of that group.
  {
    name: 'a group the actor coaches',
    session: SESSION_OF_COACHED_GROUP,
    allowed: STAFF_AND_COACHES,
  },
  // Having created a group assignment gives nothing once the actor no longer coaches the group.
  { name: 'a group the actor does not coach', session: SESSION_OF_OTHER_GROUP, allowed: STAFF },
  // The creator of an individual assignment manages it while they hold the coach role.
  {
    name: 'an individual assignment the actor created',
    session: SESSION_OF_OWN_INDIVIDUAL,
    allowed: STAFF_AND_COACHES,
  },
  // Another coach's individual assignment: only a coach who coaches the athlete today.
  {
    name: "another coach's individual assignment",
    session: SESSION_OF_OTHERS_INDIVIDUAL,
    allowed: [...STAFF, 'coach of athlete'],
  },
] as const;

describe('attendance policy: roll call sessions', () => {
  for (const { name, session, allowed } of SESSION_CASES) {
    it.each(matrixRows({ 'attendance.open': allowed }))(
      `$role → $action on ${name}: $allowed`,
      ({ role, action, allowed: expected }) => {
        expect(check(MATRIX_ACTORS[role], action, session.assignment)).toBe(expected);
      },
    );

    it.each(matrixRows(Object.fromEntries(SESSION_ACTIONS.map((action) => [action, allowed]))))(
      `$role → $action on the roll call of ${name}: $allowed`,
      ({ role, action, allowed: expected }) => {
        expect(check(MATRIX_ACTORS[role], action, session)).toBe(expected);
      },
    );
  }

  it('denies opening, admin included, on an unusable assignment', () => {
    for (const assignment of [...GARBAGE, ...UNUSABLE_ASSIGNMENTS]) {
      for (const role of ALL_ROLES) {
        expect(check(MATRIX_ACTORS[role], 'attendance.open', assignment)).toBe(false);
      }
    }
  });

  it('denies every session action, admin included, on an unusable session', () => {
    const sessions = [
      ...GARBAGE,
      { ...SESSION_OF_COACHED_GROUP, sessionId: '' },
      { assignment: SESSION_OF_COACHED_GROUP.assignment },
      { sessionId: 'session-1', assignment: null },
      ...UNUSABLE_ASSIGNMENTS.map((assignment) => ({ sessionId: 'session-9', assignment })),
    ];
    for (const session of sessions) {
      for (const action of SESSION_ACTIONS) {
        for (const role of ALL_ROLES) {
          expect(check(MATRIX_ACTORS[role], action, session)).toBe(false);
        }
      }
    }
  });
});

describe('attendance policy: one athlete and the report', () => {
  // M6-D19: the athlete, linked guardians, a coach who coaches them today, staff.
  it.each(matrixRows({ 'attendance.readAthlete': STAFF_FAMILY_AND_COACH }))(
    '$role → $action on athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, TARGET_ATHLETE)).toBe(allowed);
    },
  );

  // Staff and every current coach open the report; family never does (§4.1).
  it.each(matrixRows({ 'attendance.report': STAFF_AND_COACHES }))(
    '$role → $action (the whole report): $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, { kind: 'report' })).toBe(allowed);
    },
  );

  // One row of the report: staff on every athlete, a coach on the athletes they coach only.
  it.each(matrixRows({ 'attendance.report': [...STAFF, 'coach of athlete'] }))(
    '$role → $action (the row of athlete-1): $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, { kind: 'athlete', ...TARGET_ATHLETE })).toBe(
        allowed,
      );
    },
  );

  it('gives a coach with no coached athlete the report but no row', () => {
    const coach = MATRIX_ACTORS.coach;
    expect(COACHES).toContain('coach');
    expect(check(coach, 'attendance.report', { kind: 'report' })).toBe(true);
    expect(check(coach, 'attendance.report', { kind: 'athlete', athleteId: 'athlete-1' })).toBe(
      false,
    );
  });

  it('denies readAthlete and report, admin included, on an unusable reference', () => {
    for (const resource of [...GARBAGE, { athleteId: '' }]) {
      for (const role of ALL_ROLES) {
        expect(check(MATRIX_ACTORS[role], 'attendance.readAthlete', resource)).toBe(false);
      }
    }
    const reports = [
      ...GARBAGE,
      { kind: 'athlete', athleteId: '' },
      { kind: 'athlete' },
      { kind: 'everything' },
      TARGET_ATHLETE, // an athlete without the kind is not a report row
    ];
    for (const resource of reports) {
      for (const role of ALL_ROLES) {
        expect(check(MATRIX_ACTORS[role], 'attendance.report', resource)).toBe(false);
      }
    }
  });
});

describe('attendance policy: event roll calls (M7-D33)', () => {
  // M7 §4.1: management, admin and any coach; never the family.
  const STAFF_AND_ANY_COACH = [...STAFF, ...COACHES];

  it.each(matrixRows({ 'attendance.open': STAFF_AND_ANY_COACH }))(
    '$role → $action on an event day: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, EVENT_DAY)).toBe(allowed);
    },
  );

  it.each(
    matrixRows(Object.fromEntries(SESSION_ACTIONS.map((action) => [action, STAFF_AND_ANY_COACH]))),
  )('$role → $action on an event roll call: $allowed', ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action, EVENT_SESSION)).toBe(allowed);
  });

  it('keeps reading a training roll call with or without its kind', () => {
    const tagged = { kind: 'training', ...SESSION_OF_OTHERS_INDIVIDUAL };
    expect(check(MATRIX_ACTORS['coach of athlete'], 'attendance.mark', tagged)).toBe(true);
    expect(check(MATRIX_ACTORS.coach, 'attendance.mark', tagged)).toBe(false);
  });

  it('gives a coach who is also family of a participant the coach right, and family nothing', () => {
    expect(check(COMBINED_ACTORS.coachAndGuardianOfOther, 'attendance.mark', EVENT_SESSION)).toBe(
      true,
    );
    expect(
      check(COMBINED_ACTORS.athleteAndGuardianOfAthlete, 'attendance.mark', EVENT_SESSION),
    ).toBe(false);
  });

  it('denies every action, admin included, on an unusable event reference', () => {
    const days = [
      { kind: 'event', eventId: '' },
      { kind: 'event' },
      { kind: 'event', eventId: undefined },
      { kind: 'event', eventId: 42 },
      { eventId: 'event-1' }, // no kind: read as an assignment, which it is not
      { kind: 'meeting', eventId: 'event-1' },
    ];
    const sessions = [
      { ...EVENT_SESSION, sessionId: '' },
      { ...EVENT_SESSION, sessionId: undefined },
      { ...EVENT_SESSION, eventId: '' },
      { ...EVENT_SESSION, eventId: undefined },
      { kind: 'event', sessionId: 'session-5' },
      // An event session carrying an assignment is still an event session: it needs its event.
      { kind: 'event', sessionId: 'session-5', assignment: SESSION_OF_COACHED_GROUP.assignment },
      { sessionId: 'session-5', eventId: 'event-1' }, // no kind: a training session without one
      { kind: 'meeting', sessionId: 'session-5', eventId: 'event-1' },
      { kind: 'other', ...SESSION_OF_COACHED_GROUP },
    ];
    for (const role of ALL_ROLES) {
      for (const day of days) {
        expect(check(MATRIX_ACTORS[role], 'attendance.open', day)).toBe(false);
      }
      for (const session of sessions) {
        for (const action of SESSION_ACTIONS) {
          expect(check(MATRIX_ACTORS[role], action, session)).toBe(false);
        }
      }
    }
  });
});

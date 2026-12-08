import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import { rsvpAnswersAs } from '../event-access.js';
import {
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import {
  COMBINED_ACTORS,
  EXCLUSIVE_EVENT_FOR_ATHLETE,
  EXCLUSIVE_EVENT_OF_ATHLETE,
  OPEN_EVENT,
  OPEN_EVENT_FOR_ATHLETE,
  PARTICIPATION,
  PARTICIPATION_OF_OTHER_ATHLETE,
  UNUSABLE_EVENT_ATHLETES,
  UNUSABLE_EVENTS,
  UNUSABLE_PARTICIPATIONS,
} from '../testing/m7-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

// M7 spec §4.1, written out per cell.
const NOBODY: readonly MatrixRole[] = [];
const STAFF: readonly MatrixRole[] = ['admin', 'management'];
const STAFF_AND_ANY_COACH: readonly MatrixRole[] = [
  'admin',
  'management',
  'coach',
  'coach of athlete',
  'coach of another athlete',
];
const FAMILY: readonly MatrixRole[] = ['athlete self', 'guardian of'];

describe('eventParticipations policy (M7 §4.1)', () => {
  // M7-D3: management, admin and any coach convoke and see the list, on any event.
  it.each(
    matrixRows({
      'eventParticipations.convoke': STAFF_AND_ANY_COACH,
      'eventParticipations.readList': STAFF_AND_ANY_COACH,
    }),
  )(
    "$role → $action on an exclusive event with athlete-1's participation: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, EXCLUSIVE_EVENT_OF_ATHLETE)).toBe(allowed);
    },
  );

  // Denied case of the issue: coaches never see the checklist (M7-D10, G).
  it.each(matrixRows({ 'eventParticipations.readChecklist': STAFF }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, EXCLUSIVE_EVENT_OF_ATHLETE)).toBe(allowed);
      expect(check(MATRIX_ACTORS[role], action, OPEN_EVENT)).toBe(allowed);
    },
  );

  it.each(
    matrixRows({
      'eventParticipations.remove': STAFF_AND_ANY_COACH,
      'eventParticipations.setDisciplines': STAFF_AND_ANY_COACH,
    }),
  )("$role → $action on athlete-1's participation: $allowed", ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action, PARTICIPATION)).toBe(allowed);
  });

  // M7-D7: staff and any coach on behalf, the family on their own athletes.
  it.each(matrixRows({ 'eventParticipations.rsvp': [...STAFF_AND_ANY_COACH, ...FAMILY] }))(
    "$role → $action on athlete-1's participation: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, PARTICIPATION)).toBe(allowed);
    },
  );

  // M7-D5: the athlete or a linked guardian, on an open event only. Staff convoke instead.
  it.each(matrixRows({ 'eventParticipations.join': FAMILY }))(
    '$role → $action athlete-1 on an open event: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OPEN_EVENT_FOR_ATHLETE)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'eventParticipations.join': NOBODY }))(
    '$role → $action athlete-1 on an exclusive event: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, EXCLUSIVE_EVENT_FOR_ATHLETE)).toBe(allowed);
    },
  );

  it('denies every action, admin included, on an unusable reference', () => {
    for (const role of MATRIX_ROLES) {
      const actor = MATRIX_ACTORS[role];
      for (const event of UNUSABLE_EVENTS) {
        for (const action of [
          'eventParticipations.convoke',
          'eventParticipations.readList',
          'eventParticipations.readChecklist',
        ]) {
          expect(check(actor, action, event)).toBe(false);
        }
      }
      for (const participation of UNUSABLE_PARTICIPATIONS) {
        for (const action of [
          'eventParticipations.remove',
          'eventParticipations.setDisciplines',
          'eventParticipations.rsvp',
        ]) {
          expect(check(actor, action, participation)).toBe(false);
        }
      }
      for (const target of UNUSABLE_EVENT_ATHLETES) {
        expect(check(actor, 'eventParticipations.join', target)).toBe(false);
      }
    }
  });

  it('gives a coach who is a guardian of another athlete the coach rights, never the checklist', () => {
    const actor = COMBINED_ACTORS.coachAndGuardianOfOther;
    expect(check(actor, 'eventParticipations.readChecklist', EXCLUSIVE_EVENT_OF_ATHLETE)).toBe(
      false,
    );
    expect(check(actor, 'eventParticipations.join', OPEN_EVENT_FOR_ATHLETE)).toBe(false);
    expect(
      check(actor, 'eventParticipations.join', {
        ...OPEN_EVENT_FOR_ATHLETE,
        athleteId: 'athlete-2',
      }),
    ).toBe(true);
  });

  it('gives an athlete who is also management the checklist', () => {
    const actor = COMBINED_ACTORS.athleteAndManagement;
    expect(check(actor, 'eventParticipations.readChecklist', EXCLUSIVE_EVENT_OF_ATHLETE)).toBe(
      true,
    );
  });
});

describe('rsvpAnswersAs (M7-D7)', () => {
  const EXPECTED: Record<MatrixRole, 'staff' | 'family' | null> = {
    admin: 'staff',
    management: 'staff',
    coach: 'staff',
    'coach of athlete': 'staff',
    'coach of another athlete': 'staff',
    'ex-coach of athlete': null,
    'athlete self': 'family',
    'another athlete': null,
    'guardian of': 'family',
    'guardian of another athlete': null,
    'no role': null,
  };

  it.each(MATRIX_ROLES)("%s answers athlete-1's participation as", (role) => {
    expect(rsvpAnswersAs(MATRIX_ACTORS[role], PARTICIPATION)).toBe(EXPECTED[role]);
  });

  it('answers as staff when a coach is also the linked guardian (any time, audited)', () => {
    expect(rsvpAnswersAs(COMBINED_ACTORS.coachAndGuardianOfAthlete, PARTICIPATION)).toBe('staff');
    expect(
      rsvpAnswersAs(COMBINED_ACTORS.coachAndGuardianOfOther, PARTICIPATION_OF_OTHER_ATHLETE),
    ).toBe('staff');
  });

  it('answers null, admin included, on an unusable participation', () => {
    for (const participation of UNUSABLE_PARTICIPATIONS) {
      for (const role of MATRIX_ROLES) {
        expect(rsvpAnswersAs(MATRIX_ACTORS[role], participation as never)).toBeNull();
      }
    }
  });
});

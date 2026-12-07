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
  EXCLUSIVE_EVENT,
  EXCLUSIVE_EVENT_OF_ATHLETE,
  FAMILY_RESULT,
  OPEN_EVENT_OF_ATHLETE,
  PARTICIPATION,
  STAFF_RESULT,
  UNUSABLE_EVENTS,
  UNUSABLE_PARTICIPATIONS,
  UNUSABLE_RESULTS,
} from '../testing/m7-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

// M7 spec §4.1 and M7-D18, written out per cell.
const STAFF_AND_ANY_COACH: readonly MatrixRole[] = [
  'admin',
  'management',
  'coach',
  'coach of athlete',
  'coach of another athlete',
];
const FAMILY: readonly MatrixRole[] = ['athlete self', 'guardian of'];

describe('competitionResults policy (M7 §4.1)', () => {
  // Staff and any coach on any participation; the family on their own athlete's.
  it.each(matrixRows({ 'competitionResults.record': [...STAFF_AND_ANY_COACH, ...FAMILY] }))(
    "$role → $action on athlete-1's participation: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, PARTICIPATION)).toBe(allowed);
    },
  );

  it.each(
    matrixRows({
      'competitionResults.update': [...STAFF_AND_ANY_COACH, ...FAMILY],
      'competitionResults.delete': [...STAFF_AND_ANY_COACH, ...FAMILY],
    }),
  )(
    '$role → $action on a family-entered row of athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, FAMILY_RESULT)).toBe(allowed);
    },
  );

  // Denied case of the issue: a family editing a staff row (403 `result_staff_entered`).
  it.each(
    matrixRows({
      'competitionResults.update': STAFF_AND_ANY_COACH,
      'competitionResults.delete': STAFF_AND_ANY_COACH,
    }),
  )(
    '$role → $action on a staff-entered row of athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, STAFF_RESULT)).toBe(allowed);
    },
  );

  // The event's results: staff and any coach; the family through their own participations.
  it.each(matrixRows({ 'competitionResults.readEvent': [...STAFF_AND_ANY_COACH, ...FAMILY] }))(
    "$role → $action on an event with athlete-1's participation: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, EXCLUSIVE_EVENT_OF_ATHLETE)).toBe(allowed);
      expect(check(MATRIX_ACTORS[role], action, OPEN_EVENT_OF_ATHLETE)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'competitionResults.readEvent': STAFF_AND_ANY_COACH }))(
    '$role → $action on an event without a participation of theirs: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, EXCLUSIVE_EVENT)).toBe(allowed);
    },
  );

  it('denies every action, admin included, on an unusable reference', () => {
    for (const role of MATRIX_ROLES) {
      const actor = MATRIX_ACTORS[role];
      for (const participation of UNUSABLE_PARTICIPATIONS) {
        expect(check(actor, 'competitionResults.record', participation)).toBe(false);
      }
      // A row with no or an unknown `enteredAs` is never editable, not even by staff.
      for (const result of UNUSABLE_RESULTS) {
        expect(check(actor, 'competitionResults.update', result)).toBe(false);
        expect(check(actor, 'competitionResults.delete', result)).toBe(false);
      }
      for (const event of UNUSABLE_EVENTS) {
        expect(check(actor, 'competitionResults.readEvent', event)).toBe(false);
      }
    }
  });

  it('keeps a guardian who is also an athlete off their own staff rows', () => {
    const actor = COMBINED_ACTORS.athleteAndGuardianOfAthlete;
    expect(check(actor, 'competitionResults.update', FAMILY_RESULT)).toBe(true);
    expect(check(actor, 'competitionResults.update', STAFF_RESULT)).toBe(false);
  });
});

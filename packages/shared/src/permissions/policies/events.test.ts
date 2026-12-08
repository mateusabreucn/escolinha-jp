import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import {
  CANCELLED_EXCLUSIVE_EVENT_OF_ATHLETE,
  COMBINED_ACTORS,
  EXCLUSIVE_EVENT,
  EXCLUSIVE_EVENT_OF_ATHLETE,
  EXCLUSIVE_EVENT_OF_OTHER_ATHLETE,
  OPEN_EVENT,
  UNUSABLE_EVENTS,
} from '../testing/m7-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

// M7 spec §4.1, written out per cell.
const EVERYONE: readonly MatrixRole[] = MATRIX_ROLES;
const STAFF: readonly MatrixRole[] = ['admin', 'management'];
const STAFF_AND_ANY_COACH: readonly MatrixRole[] = [
  'admin',
  'management',
  'coach',
  'coach of athlete',
  'coach of another athlete',
];

describe('events policy (M7 §4.1)', () => {
  // Every signed-in user lists events; the rows are then filtered by `events.read`.
  it.each(matrixRows({ 'events.list': EVERYONE }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  // An open event is visible to every signed-in user (M7-D4).
  it.each(matrixRows({ 'events.read': EVERYONE, 'events.readTemplate': EVERYONE }))(
    '$role → $action on an open event: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OPEN_EVENT)).toBe(allowed);
    },
  );

  // Denied case of the issue: a family on an exclusive event without a participation.
  it.each(
    matrixRows({ 'events.read': STAFF_AND_ANY_COACH, 'events.readTemplate': STAFF_AND_ANY_COACH }),
  )(
    '$role → $action on an exclusive event without a participation: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, EXCLUSIVE_EVENT)).toBe(allowed);
    },
  );

  const WITH_ATHLETE: readonly MatrixRole[] = [
    ...STAFF_AND_ANY_COACH,
    'athlete self',
    'guardian of',
  ];
  it.each(matrixRows({ 'events.read': WITH_ATHLETE, 'events.readTemplate': WITH_ATHLETE }))(
    "$role → $action on an exclusive event with athlete-1's participation: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, EXCLUSIVE_EVENT_OF_ATHLETE)).toBe(allowed);
      // Cancelling changes no read (M7-D8).
      expect(check(MATRIX_ACTORS[role], action, CANCELLED_EXCLUSIVE_EVENT_OF_ATHLETE)).toBe(
        allowed,
      );
    },
  );

  // The rule checks the family relation itself: a participation of athlete-2 opens the event to
  // athlete-2's family only, never to athlete-1's.
  const WITH_OTHER: readonly MatrixRole[] = [
    ...STAFF_AND_ANY_COACH,
    'another athlete',
    'guardian of another athlete',
  ];
  it.each(matrixRows({ 'events.read': WITH_OTHER }))(
    "$role → $action on an exclusive event with athlete-2's participation: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, EXCLUSIVE_EVENT_OF_OTHER_ATHLETE)).toBe(allowed);
    },
  );

  // Create, edit, cancel, delete, template upload: management and admin only.
  it.each(matrixRows({ 'events.manage': STAFF }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  it('denies read and readTemplate, admin included, on an unusable event', () => {
    for (const event of UNUSABLE_EVENTS) {
      for (const role of MATRIX_ROLES) {
        expect(check(MATRIX_ACTORS[role], 'events.read', event)).toBe(false);
        expect(check(MATRIX_ACTORS[role], 'events.readTemplate', event)).toBe(false);
      }
    }
  });

  it('lets a guardian who is also an athlete see an exclusive event only through the linked athlete', () => {
    const actor = COMBINED_ACTORS.athleteAndGuardianOfAthlete;
    expect(check(actor, 'events.read', EXCLUSIVE_EVENT_OF_ATHLETE)).toBe(true);
    expect(check(actor, 'events.read', EXCLUSIVE_EVENT_OF_OTHER_ATHLETE)).toBe(true);
    expect(check(actor, 'events.read', EXCLUSIVE_EVENT)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import { COACHES, MATRIX_ACTORS, matrixRows, STAFF } from '../testing/matrix-actors.js';
import {
  ASSIGNMENT_OF_COACHED_GROUP,
  ASSIGNMENT_OF_OTHER_GROUP,
  GARBAGE,
  OTHERS_INDIVIDUAL_ASSIGNMENT,
} from '../testing/m5-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

const FAMILY = ['athlete self', 'guardian of'] as const;
const MANAGED = { athleteId: 'athlete-1', assignment: ASSIGNMENT_OF_COACHED_GROUP };
const UNMANAGED = { athleteId: 'athlete-1', assignment: ASSIGNMENT_OF_OTHER_GROUP };

describe('feedback policy', () => {
  // M5-D13: only the athlete and linked guardians write the answer; nobody else, staff included.
  it.each(matrixRows({ 'feedback.submit': FAMILY }))(
    '$role → $action for athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, MANAGED)).toBe(allowed);
    },
  );

  // M5-D14: the assignment's managers read every answer; family reads their own.
  it.each(matrixRows({ 'feedback.read': [...STAFF, ...COACHES, ...FAMILY] }))(
    '$role → $action on an assignment they manage: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, MANAGED)).toBe(allowed);
    },
  );

  // Coaching the athlete is not enough: the coach must manage that assignment.
  it.each(matrixRows({ 'feedback.read': [...STAFF, ...FAMILY] }))(
    '$role → $action on an assignment they do not manage: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, UNMANAGED)).toBe(allowed);
    },
  );

  // DEV-184: a coach of the athlete manages another coach's individual assignment of theirs.
  it.each(matrixRows({ 'feedback.read': [...STAFF, 'coach of athlete', ...FAMILY] }))(
    "$role → $action on another coach's individual assignment: $allowed",
    ({ role, action, allowed }) => {
      const target = { athleteId: 'athlete-1', assignment: OTHERS_INDIVIDUAL_ASSIGNMENT };
      expect(check(MATRIX_ACTORS[role], action, target)).toBe(allowed);
    },
  );

  it('denies every feedback action, admin included, without a usable target', () => {
    const resources = [
      ...GARBAGE,
      { athleteId: '', assignment: ASSIGNMENT_OF_COACHED_GROUP },
      { athleteId: 'athlete-1', assignment: null },
    ];
    for (const resource of resources) {
      expect(check(MATRIX_ACTORS.admin, 'feedback.read', resource)).toBe(false);
      expect(check(MATRIX_ACTORS['athlete self'], 'feedback.submit', resource)).toBe(false);
    }
  });
});

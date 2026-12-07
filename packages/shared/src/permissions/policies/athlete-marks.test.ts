import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  MATRIX_ROLES,
  matrixRows,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import { GARBAGE } from '../testing/m5-resources.js';
import { COMBINED_ACTORS } from '../testing/m7-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

// M7 spec §4.1, M7-D26 and M7-D28, written out per cell.
const STAFF: readonly MatrixRole[] = ['admin', 'management'];
const FAMILY: readonly MatrixRole[] = ['athlete self', 'guardian of'];

describe('athleteMarks policy (M7 §4.1)', () => {
  // Records, marks, speed and charts. Denied case of the issue: a coach who does not coach them.
  it.each(matrixRows({ 'athleteMarks.read': [...STAFF, 'coach of athlete', ...FAMILY] }))(
    '$role → $action of athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, { athleteId: 'athlete-1' })).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'athleteMarks.setHighlights': [...STAFF, ...FAMILY] }))(
    '$role → $action of athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, { athleteId: 'athlete-1' })).toBe(allowed);
    },
  );

  it('denies every action, admin included, on an unusable athlete', () => {
    for (const athlete of [...GARBAGE, { athleteId: '' }]) {
      for (const role of MATRIX_ROLES) {
        expect(check(MATRIX_ACTORS[role], 'athleteMarks.read', athlete)).toBe(false);
        expect(check(MATRIX_ACTORS[role], 'athleteMarks.setHighlights', athlete)).toBe(false);
      }
    }
  });

  it("never widens a coach's reach through a guardian link to another athlete", () => {
    const actor = COMBINED_ACTORS.coachAndGuardianOfOther;
    expect(check(actor, 'athleteMarks.read', { athleteId: 'athlete-1' })).toBe(false);
    expect(check(actor, 'athleteMarks.read', { athleteId: 'athlete-2' })).toBe(true);
    expect(check(actor, 'athleteMarks.setHighlights', { athleteId: 'athlete-2' })).toBe(true);
  });
});

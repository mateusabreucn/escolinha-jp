import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  matrixRows,
  STAFF,
  STAFF_AND_FAMILY,
  TARGET_ATHLETE,
} from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

// Loosely typed so one table can hold every action; an unknown action would deny admin and fail.
const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('athletes policy', () => {
  it.each(matrixRows({ 'athletes.list': STAFF }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  it.each(
    matrixRows({
      'athletes.read': STAFF_AND_FAMILY,
      'athletes.update': STAFF_AND_FAMILY,
      'athletes.updatePhoto': STAFF_AND_FAMILY,
      'athletes.updateLocked': STAFF,
      'athletes.manageSport': STAFF,
      'athletes.readHistory': STAFF,
    }),
  )('$role → $action on athlete-1: $allowed', ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action, TARGET_ATHLETE)).toBe(allowed);
  });

  it('gives a coach who is also a linked guardian the guardian rights, and no more', () => {
    const actor: Actor = { ...MATRIX_ACTORS.coach, derived: MATRIX_ACTORS['guardian of'].derived };
    expect(can(actor, 'athletes.read', TARGET_ATHLETE)).toBe(true);
    expect(can(actor, 'athletes.update', TARGET_ATHLETE)).toBe(true);
    expect(can(actor, 'athletes.updateLocked', TARGET_ATHLETE)).toBe(false);
    expect(can(actor, 'athletes.read', { athleteId: 'athlete-2' })).toBe(false);
    expect(can(actor, 'athletes.list')).toBe(false);
  });

  it('denies every athlete-scoped action, admin included, without a usable athlete id', () => {
    for (const resource of [undefined, null, {}, { athleteId: '' }, { athleteId: 42 }]) {
      expect(check(MATRIX_ACTORS.admin, 'athletes.read', resource)).toBe(false);
      expect(check(MATRIX_ACTORS['athlete self'], 'athletes.update', resource)).toBe(false);
    }
  });

  it('does not match an empty athlete id against an empty derived entry', () => {
    const actor: Actor = {
      ...MATRIX_ACTORS['no role'],
      derived: { athleteIds: [''], guardianOfAthleteIds: [''] },
    };
    expect(check(actor, 'athletes.read', { athleteId: '' })).toBe(false);
  });
});

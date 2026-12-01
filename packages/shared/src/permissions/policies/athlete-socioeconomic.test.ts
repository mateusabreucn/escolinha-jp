import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  matrixRows,
  STAFF_AND_FAMILY,
  TARGET_ATHLETE,
} from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('athleteSocioeconomic policy', () => {
  it.each(
    matrixRows({
      'athleteSocioeconomic.read': STAFF_AND_FAMILY,
      'athleteSocioeconomic.update': STAFF_AND_FAMILY,
    }),
  )('$role → $action on athlete-1: $allowed', ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action, TARGET_ATHLETE)).toBe(allowed);
  });

  it('never gives a coach socioeconomic data through the coach role', () => {
    for (const athleteId of ['athlete-1', 'athlete-2']) {
      expect(can(MATRIX_ACTORS.coach, 'athleteSocioeconomic.read', { athleteId })).toBe(false);
      expect(can(MATRIX_ACTORS.coach, 'athleteSocioeconomic.update', { athleteId })).toBe(false);
    }
  });

  it('lets a coach who is the linked guardian see their own child only', () => {
    const actor: Actor = { ...MATRIX_ACTORS.coach, derived: MATRIX_ACTORS['guardian of'].derived };
    expect(can(actor, 'athleteSocioeconomic.read', TARGET_ATHLETE)).toBe(true);
    expect(can(actor, 'athleteSocioeconomic.read', { athleteId: 'athlete-2' })).toBe(false);
  });

  it('reads X as the guardian of X and never Y, even when coaching Y (M5-D1)', () => {
    const actor: Actor = {
      ...MATRIX_ACTORS.coach,
      derived: {
        athleteIds: [],
        guardianOfAthleteIds: ['athlete-x'],
        coachedAthleteIds: ['athlete-x', 'athlete-y'],
      },
    };
    expect(can(actor, 'athleteSocioeconomic.read', { athleteId: 'athlete-x' })).toBe(true);
    expect(can(actor, 'athleteSocioeconomic.read', { athleteId: 'athlete-y' })).toBe(false);
    expect(can(actor, 'documents.read', { athleteId: 'athlete-y' })).toBe(false);
    expect(can(actor, 'athletes.readHistory', { athleteId: 'athlete-y' })).toBe(false);
    expect(can(actor, 'athleteHealth.update', { athleteId: 'athlete-y' })).toBe(false);
  });

  it('denies admin without a usable athlete id', () => {
    expect(check(MATRIX_ACTORS.admin, 'athleteSocioeconomic.read')).toBe(false);
    expect(check(MATRIX_ACTORS.admin, 'athleteSocioeconomic.update', null)).toBe(false);
  });
});

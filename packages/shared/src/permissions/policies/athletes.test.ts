import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  matrixRows,
  STAFF,
  STAFF_AND_COACHES,
  STAFF_AND_FAMILY,
  STAFF_FAMILY_AND_COACH,
  TARGET_ATHLETE,
} from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

// Loosely typed so one table can hold every action; an unknown action would deny admin and fail.
const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('athletes policy', () => {
  // M5-D2: the slim picker spans every athlete, so it takes no athlete.
  it.each(matrixRows({ 'athletes.list': STAFF, 'athletes.pick': STAFF_AND_COACHES }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  it.each(
    matrixRows({
      // M5-D1: a coach reads the athletes they coach, and nothing else on them.
      'athletes.read': STAFF_FAMILY_AND_COACH,
      'athletes.update': STAFF_AND_FAMILY,
      'athletes.updatePhoto': STAFF_AND_FAMILY,
      'athletes.updateLocked': STAFF,
      'athletes.manageSport': STAFF,
      'athletes.readHistory': STAFF,
      'athletes.invite': STAFF,
    }),
  )('$role → $action on athlete-1: $allowed', ({ role, action, allowed }) => {
    expect(check(MATRIX_ACTORS[role], action, TARGET_ATHLETE)).toBe(allowed);
  });

  // M4-D23: a guardian never changes the contact email M4-D22 trusts for invites.
  it.each(matrixRows({ 'athletes.updateContactEmail': [...STAFF, 'athlete self'] }))(
    '$role → $action on athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, TARGET_ATHLETE)).toBe(allowed);
    },
  );

  // M4-D23: a minor never grants their own image consent (LGPD art. 14); an adult does.
  it.each(matrixRows({ 'athletes.grantImageConsent': [...STAFF, 'guardian of'] }))(
    '$role → $action on a minor athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, { ...TARGET_ATHLETE, minor: true })).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'athletes.grantImageConsent': STAFF_AND_FAMILY }))(
    '$role → $action on an adult athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, { ...TARGET_ATHLETE, minor: false })).toBe(allowed);
    },
  );

  it('treats the athlete themself as a minor when the resource does not say adult', () => {
    for (const resource of [TARGET_ATHLETE, { ...TARGET_ATHLETE, minor: 'no' }]) {
      expect(check(MATRIX_ACTORS['athlete self'], 'athletes.grantImageConsent', resource)).toBe(
        false,
      );
    }
  });

  it('gives a coach who is also a linked guardian the guardian rights, and no more', () => {
    const actor: Actor = { ...MATRIX_ACTORS.coach, derived: MATRIX_ACTORS['guardian of'].derived };
    expect(can(actor, 'athletes.read', TARGET_ATHLETE)).toBe(true);
    expect(can(actor, 'athletes.update', TARGET_ATHLETE)).toBe(true);
    expect(can(actor, 'athletes.updateLocked', TARGET_ATHLETE)).toBe(false);
    expect(can(actor, 'athletes.read', { athleteId: 'athlete-2' })).toBe(false);
    expect(can(actor, 'athletes.list')).toBe(false);
  });

  it('gives a coach of group A nothing on an athlete of group B (M5-D1)', () => {
    const coachOfA: Actor = {
      ...MATRIX_ACTORS.coach,
      derived: { ...MATRIX_ACTORS.coach.derived, coachedAthleteIds: ['athlete-a'] },
    };
    expect(can(coachOfA, 'athletes.read', { athleteId: 'athlete-a' })).toBe(true);
    expect(can(coachOfA, 'athletes.read', { athleteId: 'athlete-b' })).toBe(false);
  });

  it('denies a coach every write and the history on a coached athlete', () => {
    const coach = MATRIX_ACTORS['coach of athlete'];
    for (const action of [
      'athletes.update',
      'athletes.updatePhoto',
      'athletes.updateLocked',
      'athletes.updateContactEmail',
      'athletes.manageSport',
      'athletes.readHistory',
      'athletes.invite',
    ]) {
      expect(check(coach, action, TARGET_ATHLETE)).toBe(false);
    }
    expect(check(coach, 'athletes.grantImageConsent', { ...TARGET_ATHLETE, minor: false })).toBe(
      false,
    );
  });

  it('treats a missing coached list as coaching nobody', () => {
    const coach: Actor = {
      ...MATRIX_ACTORS.coach,
      derived: { athleteIds: [], guardianOfAthleteIds: [] },
    };
    expect(can(coach, 'athletes.read', TARGET_ATHLETE)).toBe(false);
  });

  it('denies every athlete-scoped action, admin included, without a usable athlete id', () => {
    for (const resource of [undefined, null, {}, { athleteId: '' }, { athleteId: 42 }]) {
      expect(check(MATRIX_ACTORS.admin, 'athletes.read', resource)).toBe(false);
      expect(check(MATRIX_ACTORS['athlete self'], 'athletes.update', resource)).toBe(false);
      expect(check(MATRIX_ACTORS.admin, 'athletes.updateContactEmail', resource)).toBe(false);
      expect(check(MATRIX_ACTORS.admin, 'athletes.grantImageConsent', resource)).toBe(false);
    }
  });

  it('does not match an empty athlete id against an empty derived entry', () => {
    const actor: Actor = {
      ...MATRIX_ACTORS['no role'],
      roles: ['coach'],
      derived: { athleteIds: [''], guardianOfAthleteIds: [''], coachedAthleteIds: [''] },
    };
    expect(check(actor, 'athletes.read', { athleteId: '' })).toBe(false);
  });
});

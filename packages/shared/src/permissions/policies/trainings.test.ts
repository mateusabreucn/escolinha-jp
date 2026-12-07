import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  ACTOR_USER_ID,
  COACHES,
  MATRIX_ACTORS,
  matrixRows,
  STAFF,
  STAFF_AND_COACHES,
} from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

const OWN = { trainingId: 'training-1', ownerUserId: ACTOR_USER_ID, reachedAthleteIds: [] };
const OTHERS = { trainingId: 'training-2', ownerUserId: 'user-2', reachedAthleteIds: [] };
/** Another coach's training that reaches athlete-1 through an assignment (M5-D9). */
const REACHING = { ...OTHERS, reachedAthleteIds: ['athlete-1'] };
const STAFF_AND_OWNER = [...STAFF, ...COACHES];

describe('trainings policy', () => {
  it.each(matrixRows({ 'trainings.list': STAFF_AND_COACHES }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  // M5-D5: the owner must be a coach, so management and admin without the role cannot.
  it.each(matrixRows({ 'trainings.create': COACHES }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'trainings.duplicate': COACHES, 'trainings.read': STAFF_AND_COACHES }))(
    "$role → $action on another coach's training: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OTHERS)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'trainings.read': [...STAFF_AND_COACHES, 'athlete self', 'guardian of'] }))(
    '$role → $action on a training that reaches athlete-1: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, REACHING)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'trainings.update': STAFF_AND_OWNER, 'trainings.delete': STAFF_AND_OWNER }))(
    '$role → $action on their own training: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OWN)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'trainings.update': STAFF, 'trainings.delete': STAFF }))(
    "$role → $action on another coach's training: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OTHERS)).toBe(allowed);
    },
  );

  // M7-D21 and §4.1: the item's discipline link has the training's editors (staff, the owner).
  it.each(matrixRows({ 'trainings.linkDiscipline': STAFF_AND_OWNER }))(
    '$role → $action on their own training: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OWN)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'trainings.linkDiscipline': STAFF }))(
    "$role → $action on another coach's training: $allowed",
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OTHERS)).toBe(allowed);
    },
  );

  it('lets management who also coach create trainings', () => {
    const both: Actor = { ...MATRIX_ACTORS.management, roles: ['management', 'coach'] };
    expect(can(both, 'trainings.create')).toBe(true);
  });

  it('gives an ex-coach nothing on their own former training', () => {
    const exCoach = MATRIX_ACTORS['ex-coach of athlete'];
    expect(can(exCoach, 'trainings.update', OWN)).toBe(false);
    expect(can(exCoach, 'trainings.read', OWN)).toBe(false);
    expect(can(exCoach, 'trainings.create')).toBe(false);
  });

  it('denies every training-scoped action, admin included, without a usable training', () => {
    const admin: Actor = { ...MATRIX_ACTORS.admin, roles: ['admin', 'coach'] };
    const resources = [
      undefined,
      null,
      {},
      { trainingId: '', ownerUserId: ACTOR_USER_ID, reachedAthleteIds: [] },
      { trainingId: 'training-1', ownerUserId: '', reachedAthleteIds: [] },
    ];
    for (const resource of resources) {
      for (const action of [
        'trainings.read',
        'trainings.update',
        'trainings.delete',
        'trainings.duplicate',
        'trainings.linkDiscipline',
      ]) {
        expect(check(admin, action, resource)).toBe(false);
      }
    }
  });

  it('never lets family through a malformed reach list', () => {
    const resource = { ...OTHERS, reachedAthleteIds: 'athlete-1' };
    expect(check(MATRIX_ACTORS['athlete self'], 'trainings.read', resource)).toBe(false);
    expect(check(MATRIX_ACTORS.admin, 'trainings.read', resource)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import {
  MATRIX_ACTORS,
  matrixRows,
  STAFF,
  STAFF_AND_COACHES,
  type MatrixRole,
} from '../testing/matrix-actors.js';
import {
  ASSISTANT_GROUP,
  COACHLESS_GROUP,
  GARBAGE,
  LEAD_GROUP,
  OTHER_GROUP,
} from '../testing/m5-resources.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

const MANAGE = ['groups.update', 'groups.manageCoaches', 'groups.manageMembers'] as const;
const rules = (manage: readonly MatrixRole[], deactivate: readonly MatrixRole[]) => ({
  ...Object.fromEntries(MANAGE.map((action) => [action, manage])),
  'groups.deactivate': deactivate,
});

describe('groups policy', () => {
  // M5-D3: management, admin and any coach list, read and create groups.
  it.each(matrixRows({ 'groups.list': STAFF_AND_COACHES, 'groups.create': STAFF_AND_COACHES }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  it.each(matrixRows({ 'groups.read': STAFF_AND_COACHES }))(
    '$role → $action on a group they do not coach: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OTHER_GROUP)).toBe(allowed);
    },
  );

  it.each(matrixRows(rules(STAFF_AND_COACHES, STAFF_AND_COACHES)))(
    '$role → $action on a group they lead: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, LEAD_GROUP)).toBe(allowed);
    },
  );

  // An assistant edits the group and its roster, but only the lead deactivates it (M5-D3).
  it.each(matrixRows(rules(STAFF_AND_COACHES, STAFF)))(
    '$role → $action on a group they assist: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, ASSISTANT_GROUP)).toBe(allowed);
    },
  );

  it.each(matrixRows(rules(STAFF, STAFF)))(
    '$role → $action on a group they do not coach: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, OTHER_GROUP)).toBe(allowed);
    },
  );

  it.each(matrixRows(rules(STAFF, STAFF)))(
    '$role → $action on a group with no coach: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, COACHLESS_GROUP)).toBe(allowed);
    },
  );

  it('gives an ex-coach still listed as lead nothing on the group (M5-D4)', () => {
    const exCoach = MATRIX_ACTORS['ex-coach of athlete'];
    for (const action of [...MANAGE, 'groups.deactivate', 'groups.read']) {
      expect(check(exCoach, action, LEAD_GROUP)).toBe(false);
    }
  });

  it('never matches a coach entry with an empty user id', () => {
    const actor: Actor = { ...MATRIX_ACTORS.coach, userId: '' };
    const group = { groupId: 'group-1', coaches: [{ userId: '', role: 'lead' }] };
    expect(check(actor, 'groups.update', group)).toBe(false);
    expect(check(actor, 'groups.deactivate', group)).toBe(false);
  });

  it('denies every group-scoped action, admin included, without a usable group', () => {
    for (const resource of GARBAGE) {
      for (const action of [...MANAGE, 'groups.deactivate', 'groups.read']) {
        expect(check(MATRIX_ACTORS.admin, action, resource)).toBe(false);
      }
    }
  });
});

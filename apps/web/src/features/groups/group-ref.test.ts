import { can } from '@escolinha/shared';
import { describe, expect, it } from 'vitest';
import { toActor } from '@/features/auth/use-current-actor';
import { adminUser, coachUser } from '@/test/api-mocks';
import { groupRefOf, isMyGroup } from './group-ref';
import {
  assisted,
  exCoach,
  group,
  managementUser,
  outsiderCoachUser,
  sub14,
} from './test-fixtures';

const coach = toActor(coachUser);
const outsider = toActor(outsiderCoachUser);
const management = toActor(managementUser);
const admin = toActor(adminUser);

describe('groupRefOf', () => {
  it('names each coach by user id and role, the way the API builds the ref', () => {
    expect(groupRefOf(sub14)).toEqual({
      groupId: 'g-sub14',
      coaches: [
        { userId: 'user-coach', role: 'lead' },
        { userId: 'user-bia', role: 'assistant' },
      ],
    });
  });
});

describe('group rules on the ref', () => {
  it('lets the lead edit the group and deactivate it', () => {
    const ref = groupRefOf(sub14);
    expect(can(coach, 'groups.update', ref)).toBe(true);
    expect(can(coach, 'groups.manageMembers', ref)).toBe(true);
    expect(can(coach, 'groups.manageCoaches', ref)).toBe(true);
    expect(can(coach, 'groups.deactivate', ref)).toBe(true);
  });

  // Lead and assistant no longer differ (DEV-181).
  it('lets an assistant edit the group and deactivate it', () => {
    const ref = groupRefOf(assisted);
    expect(can(coach, 'groups.manageMembers', ref)).toBe(true);
    expect(can(coach, 'groups.deactivate', ref)).toBe(true);
  });

  it('keeps a coach who is not on the group read only', () => {
    const ref = groupRefOf(sub14);
    expect(can(outsider, 'groups.read', ref)).toBe(true);
    expect(can(outsider, 'groups.update', ref)).toBe(false);
    expect(can(outsider, 'groups.manageMembers', ref)).toBe(false);
    expect(can(outsider, 'groups.deactivate', ref)).toBe(false);
  });

  it('gives management and admin every group action on any group', () => {
    const ref = groupRefOf(group({ id: 'g-empty', name: 'Sem treinador', coaches: [] }));
    for (const actor of [management, admin]) {
      expect(can(actor, 'groups.update', ref)).toBe(true);
      expect(can(actor, 'groups.deactivate', ref)).toBe(true);
    }
  });

  it('still lists an ex-coach in the ref, as the API does', () => {
    const ref = groupRefOf(group({ id: 'g-x', name: 'X', coaches: [exCoach] }));
    expect(ref.coaches).toEqual([{ userId: 'user-davi', role: 'assistant' }]);
  });
});

describe('isMyGroup', () => {
  it('is true for a coach listed on the group, in any role', () => {
    expect(isMyGroup(coach, sub14)).toBe(true);
    expect(isMyGroup(coach, assisted)).toBe(true);
  });

  it('is false for a coach who is not on the group and for staff', () => {
    expect(isMyGroup(outsider, sub14)).toBe(false);
    expect(isMyGroup(management, sub14)).toBe(false);
  });
});

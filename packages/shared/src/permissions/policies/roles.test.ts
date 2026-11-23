import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import type { Actor, StoredRole } from '../types.js';

const actorWith = (roles: StoredRole[]): Actor => ({
  userId: 'user-1',
  personId: 'person-1',
  roles,
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
});

const actions = ['roles.grant', 'roles.revoke'] as const;
const targetRoles: StoredRole[] = ['admin', 'management', 'coach'];

const matrix: { role: string; roles: StoredRole[]; allowed: boolean }[] = [
  { role: 'admin', roles: ['admin'], allowed: true },
  { role: 'management', roles: ['management'], allowed: false },
  { role: 'coach', roles: ['coach'], allowed: false },
  { role: 'no role', roles: [], allowed: false },
];

const rows = matrix.flatMap((entry) =>
  actions.flatMap((action) => targetRoles.map((target) => ({ ...entry, action, target }))),
);

describe('roles policy', () => {
  it.each(rows)('$role → $action $target: $allowed', ({ roles, action, target, allowed }) => {
    expect(can(actorWith(roles), action, { role: target })).toBe(allowed);
  });
});

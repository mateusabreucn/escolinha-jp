import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import type { Actor, StoredRole } from '../types.js';

const actorWith = (roles: StoredRole[]): Actor => ({
  userId: 'user-1',
  personId: 'person-1',
  roles,
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
});

const actions = [
  'users.list',
  'users.invite',
  'users.update',
  'users.setRoles',
  'users.deactivate',
  'users.reactivate',
] as const;

const matrix: { role: string; roles: StoredRole[]; allowed: boolean }[] = [
  { role: 'admin', roles: ['admin'], allowed: true },
  { role: 'management', roles: ['management'], allowed: false },
  { role: 'coach', roles: ['coach'], allowed: false },
  { role: 'no role', roles: [], allowed: false },
  { role: 'management + coach', roles: ['management', 'coach'], allowed: false },
];

const rows = matrix.flatMap((entry) => actions.map((action) => ({ ...entry, action })));

describe('users policy', () => {
  it.each(rows)('$role → $action: $allowed', ({ roles, action, allowed }) => {
    expect(can(actorWith(roles), action)).toBe(allowed);
  });

  it('allows an admin who also holds other roles', () => {
    expect(can(actorWith(['coach', 'admin']), 'users.setRoles')).toBe(true);
  });

  it('allows an actor whose only stored role is admin even with derived roles', () => {
    const actor: Actor = {
      ...actorWith(['admin']),
      derived: { athleteIds: ['athlete-1'], guardianOfAthleteIds: ['athlete-2'] },
    };
    expect(can(actor, 'users.list')).toBe(true);
  });

  it('denies an athlete or guardian with no stored role', () => {
    const actor: Actor = {
      ...actorWith([]),
      derived: { athleteIds: ['athlete-1'], guardianOfAthleteIds: ['athlete-2'] },
    };
    for (const action of actions) expect(can(actor, action)).toBe(false);
  });
});

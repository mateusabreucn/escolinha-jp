import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import type { Actor, StoredRole } from '../types.js';

const actorWith = (roles: StoredRole[]): Actor => ({
  userId: 'user-1',
  personId: 'person-1',
  roles,
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
});

const actions = ['audit-logs.read', 'audit-logs.export'] as const;

const matrix: { role: string; roles: StoredRole[]; allowed: boolean }[] = [
  { role: 'admin', roles: ['admin'], allowed: true },
  { role: 'management', roles: ['management'], allowed: false },
  { role: 'coach', roles: ['coach'], allowed: false },
  { role: 'no role', roles: [], allowed: false },
];

const rows = matrix.flatMap((entry) => actions.map((action) => ({ ...entry, action })));

describe('audit-logs policy', () => {
  it.each(rows)('$role → $action: $allowed', ({ roles, action, allowed }) => {
    expect(can(actorWith(roles), action)).toBe(allowed);
  });
});

import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import type { Actor, StoredRole } from '../types.js';

const actorWith = (roles: StoredRole[]): Actor => ({
  userId: 'user-1',
  personId: 'person-1',
  roles,
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
});

const actions = ['sessions.list', 'sessions.revoke'] as const;

const roleCases: { role: string; roles: StoredRole[] }[] = [
  { role: 'admin', roles: ['admin'] },
  { role: 'management', roles: ['management'] },
  { role: 'coach', roles: ['coach'] },
  { role: 'no role', roles: [] },
];

const rows = roleCases.flatMap((entry) =>
  actions.flatMap((action) => [
    { ...entry, action, owner: 'own', ownerId: 'user-1', allowed: true },
    { ...entry, action, owner: "another user's", ownerId: 'user-2', allowed: false },
  ]),
);

describe('sessions policy', () => {
  it.each(rows)('$role → $action on $owner sessions: $allowed', (row) => {
    expect(can(actorWith(row.roles), row.action, { userId: row.ownerId })).toBe(row.allowed);
  });

  it('denies an empty owner id even when the actor id is empty', () => {
    const actor: Actor = { ...actorWith(['admin']), userId: '' };
    expect(can(actor, 'sessions.revoke', { userId: '' })).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import type { Actor, StoredRole } from '../types.js';

const actorWith = (roles: StoredRole[]): Actor => ({
  userId: 'user-1',
  personId: 'person-1',
  roles,
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
});

const roleCases: { role: string; roles: StoredRole[] }[] = [
  { role: 'admin', roles: ['admin'] },
  { role: 'management', roles: ['management'] },
  { role: 'coach', roles: ['coach'] },
  { role: 'no role (athlete or guardian)', roles: [] },
];

const rows = roleCases.flatMap((entry) => [
  { ...entry, owner: 'own', ownerId: 'user-1', allowed: true },
  { ...entry, owner: "another user's", ownerId: 'user-2', allowed: false },
]);

describe('passwords policy', () => {
  it.each(rows)('$role → passwords.change on $owner password: $allowed', (row) => {
    expect(can(actorWith(row.roles), 'passwords.change', { userId: row.ownerId })).toBe(
      row.allowed,
    );
  });

  it('denies an empty owner id even when the actor id is empty', () => {
    const actor: Actor = { ...actorWith(['admin']), userId: '' };
    expect(can(actor, 'passwords.change', { userId: '' })).toBe(false);
  });
});

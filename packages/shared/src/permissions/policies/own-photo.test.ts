import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import type { Actor, StoredRole } from '../types.js';

const actorWith = (roles: StoredRole[], derived: Partial<Actor['derived']> = {}): Actor => ({
  userId: 'user-1',
  personId: 'person-1',
  roles,
  derived: { athleteIds: [], guardianOfAthleteIds: [], ...derived },
});

const actions = ['ownPhoto.read', 'ownPhoto.update', 'ownPhoto.remove'] as const;

const actors: { role: string; actor: Actor }[] = [
  { role: 'admin', actor: actorWith(['admin']) },
  { role: 'management', actor: actorWith(['management']) },
  { role: 'coach', actor: actorWith(['coach'], { coachedAthleteIds: ['athlete-2'] }) },
  { role: 'athlete', actor: actorWith([], { athleteIds: ['athlete-1'] }) },
  { role: 'guardian', actor: actorWith([], { guardianOfAthleteIds: ['athlete-2'] }) },
  { role: 'no role', actor: actorWith([]) },
];

const rows = actors.flatMap((entry) =>
  actions.flatMap((action) => [
    { ...entry, action, owner: 'their own', personId: 'person-1', allowed: true },
    { ...entry, action, owner: "another person's", personId: 'person-2', allowed: false },
  ]),
);

describe('own photo policy', () => {
  it.each(rows)('$role → $action on $owner photo: $allowed', (row) => {
    expect(can(row.actor, row.action, { personId: row.personId })).toBe(row.allowed);
  });

  it.each(actions)('%s denies an empty person id even when the actor has none', (action) => {
    const actor: Actor = { ...actorWith(['admin']), personId: '' };
    expect(can(actor, action, { personId: '' })).toBe(false);
  });
});

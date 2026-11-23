import { describe, expect, it } from 'vitest';
import * as shared from './index.js';
import type { Actor, DerivedRole, StoredRole } from './index.js';

describe('@escolinha/shared permissions exports', () => {
  it('exports can, definePolicy and the role lists', () => {
    expect(typeof shared.can).toBe('function');
    expect(typeof shared.definePolicy).toBe('function');
    expect(shared.STORED_ROLES).toEqual(['admin', 'management', 'coach']);
    expect(shared.DERIVED_ROLES).toEqual(['athlete', 'guardian']);
  });

  it('exports the Actor, StoredRole and DerivedRole types', () => {
    const stored: StoredRole = 'coach';
    const derived: DerivedRole = 'guardian';
    const actor: Actor = {
      userId: 'user-1',
      personId: 'person-1',
      roles: [stored],
      derived: { athleteIds: [], guardianOfAthleteIds: [] },
    };
    expect(shared.can(actor, 'users.list')).toBe(false);
    expect(derived).toBe('guardian');
  });
});

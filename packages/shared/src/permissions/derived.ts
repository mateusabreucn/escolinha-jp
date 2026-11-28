import type { Actor, DerivedRole } from './types.js';

/**
 * The derived roles an actor holds, in `DERIVED_ROLES` order: `athlete` when their person has an
 * athlete record, `guardian` when it has guardian links. For display (`GET /auth/me`, the
 * context switcher); rules check `actor.derived` against the athlete, never this list.
 */
export function derivedRolesOf(derived: Actor['derived']): DerivedRole[] {
  const roles: DerivedRole[] = [];
  if (derived.athleteIds.length > 0) roles.push('athlete');
  if (derived.guardianOfAthleteIds.length > 0) roles.push('guardian');
  return roles;
}

/** Roles stored in `user_roles` and granted by an admin (system spec §3.2). */
export const STORED_ROLES = ['admin', 'management', 'coach'] as const;
export type StoredRole = (typeof STORED_ROLES)[number];

/** Roles that follow from the data (an athlete record, guardian links). Never granted by hand. */
export const DERIVED_ROLES = ['athlete', 'guardian'] as const;
export type DerivedRole = (typeof DERIVED_ROLES)[number];

/**
 * The person making a request, as the API loads it from the session. The panel builds the same
 * shape from `GET /auth/me`. Derived lists are empty until M4 adds athletes and guardians.
 */
export interface Actor {
  userId: string;
  personId: string;
  roles: StoredRole[];
  derived: { athleteIds: string[]; guardianOfAthleteIds: string[] };
}

/** For policy files only. Services and screens ask `can()`, never the role list. */
export const hasRole = (actor: Actor, role: StoredRole): boolean => actor.roles.includes(role);

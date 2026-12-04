/** Roles stored in `user_roles` and granted by an admin (system spec §3.2). */
export const STORED_ROLES = ['admin', 'management', 'coach'] as const;
export type StoredRole = (typeof STORED_ROLES)[number];

/** Roles that follow from the data (an athlete record, guardian links). Never granted by hand. */
export const DERIVED_ROLES = ['athlete', 'guardian'] as const;
export type DerivedRole = (typeof DERIVED_ROLES)[number];

/**
 * The person making a request, as the API loads it from the session. The panel builds the same
 * shape from `GET /auth/me`.
 */
export interface Actor {
  userId: string;
  personId: string;
  roles: StoredRole[];
  derived: {
    athleteIds: string[];
    guardianOfAthleteIds: string[];
    /**
     * The athletes a coach coaches today (M5-D1), loaded by the API per request for users with
     * the `coach` role only. Never sent to the panel (`GET /auth/me` gives a count), so the panel
     * leaves it out and the coach rules answer no there; where the panel needs one of their
     * outcomes, the API sends it as a flag (`AssignmentDetail.canUpdate`, DEV-184). Missing
     * counts as empty.
     */
    coachedAthleteIds?: string[];
  };
}

/** For policy files only. Services and screens ask `can()`, never the role list. */
export const hasRole = (actor: Actor, role: StoredRole): boolean => actor.roles.includes(role);

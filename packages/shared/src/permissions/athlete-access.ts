import type { Rule } from './define-policy.js';
import { hasRole, type Actor } from './types.js';

/**
 * The athlete an athlete-scoped action targets: the loaded athlete row's id, never an id taken
 * from the URL alone.
 */
export interface AthleteRef {
  athleteId: string;
}

// The resource is typed, but a JavaScript caller can still pass nothing or garbage: deny then.
export const athleteIdOf = (resource: AthleteRef | null | undefined): string | null =>
  typeof resource?.athleteId === 'string' && resource.athleteId !== '' ? resource.athleteId : null;

/** Admin and management: act on every athlete (M4 spec §4.2). */
export const isStaff = (actor: Actor): boolean =>
  hasRole(actor, 'admin') || hasRole(actor, 'management');

/**
 * Holds the stored `coach` role now. Every coach rule asks it first: an ex-coach keeps their
 * `coaches` row and their place in old groups, but loses all coach access (M5-D4).
 */
export const isCoach = (actor: Actor): boolean => hasRole(actor, 'coach');

/**
 * A current coach who coaches this athlete (M5-D1): it is in `actor.derived.coachedAthleteIds`,
 * which the API loads per request for coach users only. The panel gets no list (`GET /auth/me`
 * sends a count), so there the rule answers no and the API stays the authority.
 */
export const coachesAthlete = (actor: Actor, athleteId: string): boolean =>
  isCoach(actor) && (actor.derived.coachedAthleteIds ?? []).includes(athleteId);

/** The athlete themself: the actor's person owns this athlete record. */
export const isSelf = (actor: Actor, athleteId: string): boolean =>
  actor.derived.athleteIds.includes(athleteId);

/** A guardian linked to this athlete in `athlete_guardians`. */
export const isLinkedGuardian = (actor: Actor, athleteId: string): boolean =>
  actor.derived.guardianOfAthleteIds.includes(athleteId);

/**
 * Staff only, on a given athlete. The athlete must still be given, so the service loads it
 * first and later rules (coaches by group, M5) slot in without changing callers.
 */
export const staffOnAthlete: Rule<AthleteRef> = (actor, resource) =>
  athleteIdOf(resource) !== null && isStaff(actor);

/**
 * The relationship rule: staff on every athlete; the athlete themself and their linked guardians
 * on that athlete only. Coaches get nothing from this rule: writes, socioeconomic data, documents
 * and history stay family and staff only (M4-D7, M5-D1).
 */
export const staffOrFamilyOfAthlete: Rule<AthleteRef> = (actor, resource) => {
  const athleteId = athleteIdOf(resource);
  if (athleteId === null) return false;
  return isStaff(actor) || isSelf(actor, athleteId) || isLinkedGuardian(actor, athleteId);
};

/**
 * The read rule for the profile, health and guardians (M5-D1): staff and family as above, plus a
 * current coach on an athlete they coach. Read only: no write action uses it.
 */
export const staffFamilyOrCoachOfAthlete: Rule<AthleteRef> = (actor, resource) => {
  const athleteId = athleteIdOf(resource);
  if (athleteId === null) return false;
  return staffOrFamilyOfAthlete(actor, resource) || coachesAthlete(actor, athleteId);
};

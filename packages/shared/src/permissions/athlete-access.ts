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
 * on that athlete only. Coaches get nothing from their role in M4 (M4-D7).
 */
export const staffOrFamilyOfAthlete: Rule<AthleteRef> = (actor, resource) => {
  const athleteId = athleteIdOf(resource);
  if (athleteId === null) return false;
  return isStaff(actor) || isSelf(actor, athleteId) || isLinkedGuardian(actor, athleteId);
};

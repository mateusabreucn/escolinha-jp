// Test support for the policy matrix tests; excluded from the build (tsconfig.build.json).
import type { Actor, StoredRole } from '../types.js';

/** The athlete every athlete-scoped matrix row targets. */
export const TARGET_ATHLETE = { athleteId: 'athlete-1' } as const;

/** Every matrix actor is this user, so loaded rows can name them as coach, owner or author. */
export const ACTOR_USER_ID = 'user-1';

const actor = (roles: StoredRole[], derived: Partial<Actor['derived']> = {}): Actor => ({
  userId: ACTOR_USER_ID,
  personId: 'person-1',
  roles,
  derived: { athleteIds: [], guardianOfAthleteIds: [], ...derived },
});

/**
 * One actor per matrix row. The family rows differ only in how they relate to `TARGET_ATHLETE`:
 * the athlete themself, a linked guardian, and the same derived roles on another athlete. The
 * coach rows differ in whether they coach it (M5-D1); the ex-coach still carries a coached list
 * but no longer holds the role, which must deny (M5-D4).
 */
export const MATRIX_ACTORS = {
  admin: actor(['admin']),
  management: actor(['management']),
  coach: actor(['coach']),
  'coach of athlete': actor(['coach'], { coachedAthleteIds: ['athlete-1'] }),
  'coach of another athlete': actor(['coach'], { coachedAthleteIds: ['athlete-2'] }),
  'ex-coach of athlete': actor([], { coachedAthleteIds: ['athlete-1'] }),
  'athlete self': actor([], { athleteIds: ['athlete-1'] }),
  'another athlete': actor([], { athleteIds: ['athlete-2'] }),
  'guardian of': actor([], { guardianOfAthleteIds: ['athlete-1'] }),
  'guardian of another athlete': actor([], { guardianOfAthleteIds: ['athlete-2'] }),
  'no role': actor([]),
} as const satisfies Record<string, Actor>;

export type MatrixRole = keyof typeof MATRIX_ACTORS;

export const MATRIX_ROLES = Object.keys(MATRIX_ACTORS) as MatrixRole[];

/** Admin and management: every athlete (M4 spec §4.2). */
export const STAFF: readonly MatrixRole[] = ['admin', 'management'];

/** Staff plus the athlete themself and their linked guardians. */
export const STAFF_AND_FAMILY: readonly MatrixRole[] = [...STAFF, 'athlete self', 'guardian of'];

/** Every actor holding the stored `coach` role, whatever athletes they coach. */
export const COACHES: readonly MatrixRole[] = [
  'coach',
  'coach of athlete',
  'coach of another athlete',
];

/** Staff and every coach: the shared library, groups list and picker (M5 spec §4.1). */
export const STAFF_AND_COACHES: readonly MatrixRole[] = [...STAFF, ...COACHES];

/** Staff, family and the coach who coaches `TARGET_ATHLETE` (M5-D1). */
export const STAFF_FAMILY_AND_COACH: readonly MatrixRole[] = [
  ...STAFF_AND_FAMILY,
  'coach of athlete',
];

/**
 * Expands `{ action: allowed roles }` into one row per role × action, so a test reads
 * `$role → $action: $allowed`.
 */
export function matrixRows<A extends string>(expected: Record<A, readonly MatrixRole[]>) {
  return (Object.entries(expected) as [A, readonly MatrixRole[]][]).flatMap(([action, allowed]) =>
    MATRIX_ROLES.map((role) => ({ role, action, allowed: allowed.includes(role) })),
  );
}

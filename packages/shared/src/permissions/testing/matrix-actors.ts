// Test support for the policy matrix tests; excluded from the build (tsconfig.build.json).
import type { Actor, StoredRole } from '../types.js';

/** The athlete every athlete-scoped matrix row targets. */
export const TARGET_ATHLETE = { athleteId: 'athlete-1' } as const;

const actor = (roles: StoredRole[], derived: Partial<Actor['derived']> = {}): Actor => ({
  userId: 'user-1',
  personId: 'person-1',
  roles,
  derived: { athleteIds: [], guardianOfAthleteIds: [], ...derived },
});

/**
 * One actor per matrix row. The family rows differ only in how they relate to `TARGET_ATHLETE`:
 * the athlete themself, a linked guardian, and the same derived roles on another athlete.
 */
export const MATRIX_ACTORS = {
  admin: actor(['admin']),
  management: actor(['management']),
  coach: actor(['coach']),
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

/**
 * Expands `{ action: allowed roles }` into one row per role × action, so a test reads
 * `$role → $action: $allowed`.
 */
export function matrixRows<A extends string>(expected: Record<A, readonly MatrixRole[]>) {
  return (Object.entries(expected) as [A, readonly MatrixRole[]][]).flatMap(([action, allowed]) =>
    MATRIX_ROLES.map((role) => ({ role, action, allowed: allowed.includes(role) })),
  );
}

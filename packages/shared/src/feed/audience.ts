import type { StoredRole } from '../permissions/types.js';
import type { PostTargetRole } from './labels.js';

export type PostTarget =
  | { kind: 'everyone' }
  | { kind: 'role'; role: PostTargetRole }
  | { kind: 'group'; groupId: string }
  | { kind: 'athlete'; athleteId: string };

export interface PostAudienceInput {
  authorUserId: string;
  deletedAt: Date | string | null;
  targets: readonly PostTarget[];
}

/**
 * Plain inputs for `postReaches` (M8-D8). Callers exclude inactive athletes and soft-deleted
 * people when populating athlete ids, linked athlete ids and group memberships; `personDeleted`
 * guards the actor's own person record as well.
 */
export interface FeedActor {
  userId: string;
  roles: readonly StoredRole[];
  /** True when the actor's own person is soft-deleted; never counts as member, athlete or link. */
  personDeleted?: boolean;
  /** Active/on_leave athlete ids belonging to the actor. */
  athleteIds: readonly string[];
  /** Active/on_leave athlete ids linked to the actor as guardian. */
  linkedAthleteIds: readonly string[];
  /** Current group memberships of `athleteIds` and `linkedAthleteIds`. */
  athleteGroupIds: readonly string[];
  /** Groups the actor currently coaches (applied only when `roles` includes `coach`). */
  coachedGroupIds: readonly string[];
  /** Athletes the actor currently coaches (M5-D1; applied only when `roles` includes `coach`). */
  coachedAthleteIds: readonly string[];
}

/**
 * Single audience rule for Mural posts (M8-D8), mirroring the SQL twin in the posts repository.
 *
 * Rules in exact order:
 * 1. The post is not deleted.
 * 2. Management and admin reach every post.
 * 3. The author reaches their own post.
 * 4. Otherwise, at least one target matches the actor.
 */
export function postReaches(actor: FeedActor, post: PostAudienceInput): boolean {
  if (post.deletedAt !== null) return false;

  if (actor.roles.includes('admin') || actor.roles.includes('management')) return true;

  if (post.authorUserId !== '' && actor.userId === post.authorUserId) return true;

  const isCoach = actor.roles.includes('coach');
  const athleteIds = actor.personDeleted ? [] : actor.athleteIds;
  const linkedAthleteIds = actor.personDeleted ? [] : actor.linkedAthleteIds;
  const athleteGroupIds = actor.personDeleted ? [] : actor.athleteGroupIds;

  for (const target of post.targets) {
    switch (target.kind) {
      case 'everyone':
        return true;
      case 'role':
        if (target.role === 'coach' && isCoach) return true;
        if (target.role === 'athlete' && athleteIds.length > 0) return true;
        if (target.role === 'guardian' && linkedAthleteIds.length > 0) return true;
        break;
      case 'group':
        if (athleteGroupIds.includes(target.groupId)) return true;
        if (isCoach && actor.coachedGroupIds.includes(target.groupId)) return true;
        break;
      case 'athlete':
        if (athleteIds.includes(target.athleteId)) return true;
        if (linkedAthleteIds.includes(target.athleteId)) return true;
        if (isCoach && actor.coachedAthleteIds.includes(target.athleteId)) return true;
        break;
    }
  }

  return false;
}

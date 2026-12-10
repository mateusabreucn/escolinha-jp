import type { Actor, StoredRole } from '../permissions/types.js';
import type { FeedActor, PostTarget } from './audience.js';
import type { PostType } from './labels.js';

/** Maximum number of pinned posts at once (M8-D4). */
export const POST_MAX_PINNED = 3;
/** Maximum number of images per post (M8-D6). */
export const POST_MAX_IMAGES = 6;
/** Minimum and maximum number of options on a poll (M8-D11). */
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 10;

export interface CoachTargetScope {
  coachedGroupIds: readonly string[];
  coachedAthleteIds: readonly string[];
}

/**
 * Checks whether a coach (without management/admin role) may publish to all targets (M8-D3).
 * Coaches may only target groups they coach today and athletes they coach today (M5-D1).
 */
export function coachTargetsAllowed(
  targets: readonly PostTarget[],
  scope: CoachTargetScope,
): boolean {
  if (targets.length === 0) return false;
  const groups = new Set(scope.coachedGroupIds);
  const athletes = new Set(scope.coachedAthleteIds);
  return targets.every((target) => {
    if (target.kind === 'group') return groups.has(target.groupId);
    if (target.kind === 'athlete') return athletes.has(target.athleteId);
    return false;
  });
}

/** True when `targets` consists solely of `{ kind: 'everyone' }` (M8-D2, M8-D7). */
export function isEveryoneOnly(targets: readonly PostTarget[]): boolean {
  return targets.length === 1 && targets[0]?.kind === 'everyone';
}

/** Only management and admin may mark a post as public (M8-D7). */
export function postPublicAllowedForActor(actor: { roles: readonly StoredRole[] }): boolean {
  return actor.roles.includes('admin') || actor.roles.includes('management');
}

export type VoteActor =
  | Pick<FeedActor, 'roles' | 'personDeleted' | 'athleteIds' | 'linkedAthleteIds'>
  | Pick<Actor, 'roles' | 'derived'>;

/**
 * Who may cast a vote in a poll (M8-D11): a coach, an athlete or a guardian.
 * Users who only hold management or admin read results and cannot vote.
 */
export function canVote(actor: VoteActor): boolean {
  if (actor.roles.includes('coach')) return true;
  if ('derived' in actor) {
    return actor.derived.athleteIds.length > 0 || actor.derived.guardianOfAthleteIds.length > 0;
  }
  if (actor.personDeleted) return false;
  return actor.athleteIds.length > 0 || actor.linkedAthleteIds.length > 0;
}

function toMillis(value: Date | string): number {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

export interface PollOpenInput {
  type?: PostType;
  deletedAt?: Date | string | null;
  pollClosesAt: Date | string | null;
  pollClosedAt: Date | string | null;
}

/** True when the poll is open for voting at `now` (M8-D11). */
export function pollIsOpen(post: PollOpenInput, now: Date | string): boolean {
  if (post.type !== undefined && post.type !== 'poll') return false;
  if (post.deletedAt !== undefined && post.deletedAt !== null) return false;
  if (post.pollClosedAt !== null) return false;
  if (post.pollClosesAt === null) return true;
  return toMillis(post.pollClosesAt) > toMillis(now);
}

export interface PinnedOrderInput {
  pinnedAt: Date | string | null;
  createdAt: Date | string;
  id?: string;
}

/**
 * Comparator for the Mural order (M8-D4): pinned posts first (newest pin first), then unpinned
 * posts by publication time (newest first), with `id` as a deterministic tie-breaker when present.
 */
export function pinnedOrder(a: PinnedOrderInput, b: PinnedOrderInput): number {
  const aPinned = a.pinnedAt !== null;
  const bPinned = b.pinnedAt !== null;
  if (aPinned !== bPinned) return aPinned ? -1 : 1;
  if (aPinned && bPinned) {
    const pinDiff = toMillis(b.pinnedAt!) - toMillis(a.pinnedAt!);
    if (pinDiff !== 0) return pinDiff;
  }
  const createdDiff = toMillis(b.createdAt) - toMillis(a.createdAt);
  if (createdDiff !== 0) return createdDiff;
  if (a.id !== undefined && b.id !== undefined && a.id !== b.id) {
    return a.id < b.id ? -1 : 1;
  }
  return 0;
}

/** Validates a vote set against a poll's single/multiple mode and known option ids (M8-D11). */
export function voteIsValid(
  optionIds: readonly string[],
  poll: { pollMultiple: boolean; validOptionIds: readonly string[] },
): boolean {
  if (optionIds.length < 1) return false;
  if (!poll.pollMultiple && optionIds.length !== 1) return false;
  if (poll.pollMultiple && optionIds.length > POLL_MAX_OPTIONS) return false;
  const unique = new Set(optionIds);
  if (unique.size !== optionIds.length) return false;
  const valid = new Set(poll.validOptionIds);
  return optionIds.every((id) => valid.has(id));
}

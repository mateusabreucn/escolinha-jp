import { postReaches, type FeedActor, type PostTarget } from '../feed/audience.js';
import { POST_TARGET_ROLES, type PostTargetRole } from '../feed/labels.js';
import { canVote, coachTargetsAllowed } from '../feed/rules.js';
import { isCoach, isStaff } from './athlete-access.js';
import { isActorUser, isList } from './coach-access.js';
import type { Actor } from './types.js';

// Feed, comments and poll rules (M8 spec §4.1, M8-D3, D8, D10, D11).
// Every ref is validated at runtime: a missing id, unknown target kind/role, missing deletedAt
// or bad scope denies everyone, admin included.

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value !== '';

const isPostTargetRole = (value: unknown): value is PostTargetRole =>
  (POST_TARGET_ROLES as readonly unknown[]).includes(value);

const isOptionalStringList = (value: unknown): value is readonly string[] | undefined =>
  value === undefined || (Array.isArray(value) && value.every((item) => typeof item === 'string'));

/**
 * Per-actor feed scope loaded by the service (M8-D3, M8-D8, M8-D11).
 *
 * `Actor.derived` carries all athlete links (including inactive athletes, M4-D6) and
 * `coachedAthleteIds` (M5-D1), but not group memberships or coached groups. The service loads
 * those per request and passes them here.
 *
 * Security invariants:
 * - `activeAthleteIds` and `activeLinkedAthleteIds` are intersected with `actor.derived` so
 *   passing another family's athlete id never grants access. Omitting `scope` or either list
 *   counts as empty (`[]`, fail closed) so inactive athletes are never treated as active (M8-D8).
 * - `coachedGroupIds` and `actor.derived.coachedAthleteIds` only apply when `actor` holds the
 *   stored `coach` role (`postReaches` and `coachTargetsAllowed` enforce this).
 */
export interface ActorFeedScope {
  /** Current group memberships of the actor's active/on_leave athletes and linked athletes. */
  athleteGroupIds?: readonly string[];
  /** Groups the actor currently coaches (applied only when `actor` holds `coach`). */
  coachedGroupIds?: readonly string[];
  /** Active/on_leave subset of `actor.derived.athleteIds` (M8-D8). Missing counts as `[]`. */
  activeAthleteIds?: readonly string[];
  /** Active/on_leave subset of `actor.derived.guardianOfAthleteIds` (M8-D8). Missing counts as `[]`. */
  activeLinkedAthleteIds?: readonly string[];
  /** True when the actor's own person is soft-deleted (M8-D8). */
  personDeleted?: boolean;
}

/** A loaded post with its author, soft-delete state and targets (M8-D8). */
export interface PostRef {
  postId: string;
  authorUserId: string;
  deletedAt: Date | string | null;
  targets: readonly PostTarget[];
  scope?: ActorFeedScope;
}

/** Input to `posts.create` (M8-D3). */
export interface PostCreateRef {
  targets: readonly PostTarget[];
  pin?: boolean;
  isPublic?: boolean;
  scope?: ActorFeedScope;
}

/** Input to `posts.update` (M8-D3, M8-D4). */
export interface PostUpdateRef extends PostRef {
  nextTargets?: readonly PostTarget[];
  pin?: boolean;
  isPublic?: boolean;
}

/** A loaded post with its comment-open flag for `postComments.create` (M8-D10). */
export interface PostCommentCreateRef extends PostRef {
  commentsOpen: boolean;
}

/** A loaded comment on a loaded post for `postComments.update` / `.delete` (M8-D10). */
export interface PostCommentRef extends PostRef {
  comment: {
    commentId: string;
    authorUserId: string;
    deleted: boolean;
  };
}

/** A loaded poll with its open state (computed via `pollIsOpen`) for `pollVotes.cast` (M8-D11). */
export interface PollRef extends PostRef {
  pollOpen: boolean;
}

/** A loaded poll plus whether the caller has already voted, for `pollVotes.readResults` (M8-D11). */
export interface PollResultsRef extends PollRef {
  actorHasVoted: boolean;
}

export function isUsableFeedScope(scope: ActorFeedScope | undefined): boolean {
  if (scope === undefined) return true;
  if (typeof scope !== 'object' || scope === null) return false;
  return (
    isOptionalStringList(scope.athleteGroupIds) &&
    isOptionalStringList(scope.coachedGroupIds) &&
    isOptionalStringList(scope.activeAthleteIds) &&
    isOptionalStringList(scope.activeLinkedAthleteIds) &&
    (scope.personDeleted === undefined || typeof scope.personDeleted === 'boolean')
  );
}

export function isUsablePostTarget(target: PostTarget | null | undefined): target is PostTarget {
  if (typeof target !== 'object' || target === null) return false;
  switch (target.kind) {
    case 'everyone':
      return true;
    case 'role':
      return isPostTargetRole(target.role);
    case 'group':
      return isNonEmptyString(target.groupId);
    case 'athlete':
      return isNonEmptyString(target.athleteId);
    default:
      return false;
  }
}

export function isUsablePost(post: PostRef | null | undefined): post is PostRef {
  if (typeof post !== 'object' || post === null) return false;
  const validDeletedAt =
    post.deletedAt === null || post.deletedAt instanceof Date || isNonEmptyString(post.deletedAt);
  return (
    isNonEmptyString(post.postId) &&
    isNonEmptyString(post.authorUserId) &&
    validDeletedAt &&
    isList(post.targets) &&
    post.targets.every(isUsablePostTarget) &&
    isUsableFeedScope(post.scope)
  );
}

export function isUsablePostCreate(
  input: PostCreateRef | null | undefined,
): input is PostCreateRef {
  if (typeof input !== 'object' || input === null) return false;
  return (
    isList(input.targets) &&
    input.targets.length > 0 &&
    input.targets.every(isUsablePostTarget) &&
    (input.pin === undefined || typeof input.pin === 'boolean') &&
    (input.isPublic === undefined || typeof input.isPublic === 'boolean') &&
    isUsableFeedScope(input.scope)
  );
}

export function isUsablePostComment(ref: PostCommentRef | null | undefined): ref is PostCommentRef {
  return (
    isUsablePost(ref) &&
    typeof ref.comment === 'object' &&
    ref.comment !== null &&
    isNonEmptyString(ref.comment.commentId) &&
    isNonEmptyString(ref.comment.authorUserId) &&
    typeof ref.comment.deleted === 'boolean'
  );
}

export function isUsablePoll(ref: PollRef | null | undefined): ref is PollRef {
  return isUsablePost(ref) && typeof ref.pollOpen === 'boolean';
}

export function isUsablePollResults(ref: PollResultsRef | null | undefined): ref is PollResultsRef {
  return isUsablePoll(ref) && typeof ref.actorHasVoted === 'boolean';
}

/** Converts an `Actor` and its per-request `ActorFeedScope` into the plain `FeedActor` input. */
export function toFeedActor(actor: Actor, scope?: ActorFeedScope): FeedActor {
  const derivedAthletes = actor.derived.athleteIds;
  const derivedLinked = actor.derived.guardianOfAthleteIds;
  const athleteIds = (scope?.activeAthleteIds ?? []).filter((id) => derivedAthletes.includes(id));
  const linkedAthleteIds = (scope?.activeLinkedAthleteIds ?? []).filter((id) =>
    derivedLinked.includes(id),
  );

  return {
    userId: actor.userId,
    roles: actor.roles,
    personDeleted: scope?.personDeleted === true,
    athleteIds,
    linkedAthleteIds,
    athleteGroupIds: scope?.athleteGroupIds ?? [],
    coachedGroupIds: scope?.coachedGroupIds ?? [],
    coachedAthleteIds: actor.derived.coachedAthleteIds ?? [],
  };
}

/** Single audience check for any post-scoped read, image, like or comment (M8-D8). */
export function reachesPost(actor: Actor, post: PostRef | null | undefined): boolean {
  if (!isUsablePost(post)) return false;
  return postReaches(toFeedActor(actor, post.scope), post);
}

/** Staff on any non-deleted post, or a current coach on their own non-deleted post (M8-D3, D4). */
export function staffOrCoachAuthor(actor: Actor, post: PostRef | null | undefined): boolean {
  if (!isUsablePost(post) || post.deletedAt !== null) return false;
  return isStaff(actor) || (isCoach(actor) && isActorUser(actor, post.authorUserId));
}

/** Checks M8-D3 coach scope on targets and staff-only flags (`pin`, `isPublic`). */
export function coachAllowsTargetsAndFlags(
  actor: Actor,
  targets: readonly PostTarget[],
  flags: { pin?: boolean; isPublic?: boolean },
  scope?: ActorFeedScope,
): boolean {
  if (!isCoach(actor)) return false;
  if (flags.pin === true || flags.isPublic === true) return false;
  return coachTargetsAllowed(targets, {
    coachedGroupIds: scope?.coachedGroupIds ?? [],
    coachedAthleteIds: actor.derived.coachedAthleteIds ?? [],
  });
}

/** Whether `actor` may cast a poll vote on `poll` (M8-D11). */
export function mayCastPollVote(actor: Actor, poll: PollRef | null | undefined): boolean {
  if (!isUsablePoll(poll) || poll.pollOpen !== true) return false;
  const feedActor = toFeedActor(actor, poll.scope);
  return postReaches(feedActor, poll) && canVote(feedActor);
}

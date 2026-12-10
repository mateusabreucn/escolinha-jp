import { isStaff } from '../athlete-access.js';
import { isList } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';
import {
  coachAllowsTargetsAndFlags,
  isUsablePost,
  isUsablePostCreate,
  isUsablePostTarget,
  reachesPost,
  staffOrCoachAuthor,
  type PostCreateRef,
  type PostRef,
  type PostUpdateRef,
} from '../feed-access.js';

const readPost: Rule<PostRef> = (actor, post) => reachesPost(actor, post);

const createPost: Rule<PostCreateRef> = (actor, input) => {
  if (!isUsablePostCreate(input)) return false;
  if (isStaff(actor)) return true;
  return coachAllowsTargetsAndFlags(
    actor,
    input.targets,
    { pin: input.pin, isPublic: input.isPublic },
    input.scope,
  );
};

const updatePost: Rule<PostUpdateRef> = (actor, ref) => {
  if (!isUsablePost(ref) || ref.deletedAt !== null) return false;
  if (
    ref.nextTargets !== undefined &&
    (!isList(ref.nextTargets) ||
      ref.nextTargets.length === 0 ||
      !ref.nextTargets.every(isUsablePostTarget))
  ) {
    return false;
  }
  if (ref.pin !== undefined && typeof ref.pin !== 'boolean') return false;
  if (ref.isPublic !== undefined && typeof ref.isPublic !== 'boolean') return false;
  if (isStaff(actor)) return true;
  if (!staffOrCoachAuthor(actor, ref)) return false;
  if (ref.pin === true || ref.isPublic === true) return false;
  if (ref.nextTargets !== undefined) {
    return coachAllowsTargetsAndFlags(actor, ref.nextTargets, {}, ref.scope);
  }
  return true;
};

/**
 * Mural posts (M8 spec §4.1, M8-D3, D4, D7, D8, D12, D13).
 *
 * - `list`, `highlights`, `unreadCount`, `markSeen`: any signed-in user; rows are filtered by
 *   `postReaches` / its SQL twin.
 * - `read`: staff on every non-deleted post; coaches, athletes and guardians on posts they reach.
 * - `create`: staff on any target/flag; coaches only on own groups and own athletes, no pin, no
 *   public.
 * - `update`, `delete`, `closeComments`, `closePoll`: staff on any non-deleted post; coaches on
 *   their own non-deleted posts (`update` enforces M8-D3 targets and flags).
 * - `pin`, `makePublic`: management and admin only.
 */
export const postsPolicy = definePolicy('posts', {
  list: () => true,
  read: readPost,
  highlights: () => true,
  unreadCount: () => true,
  markSeen: () => true,
  create: createPost,
  update: updatePost,
  delete: staffOrCoachAuthor,
  pin: isStaff,
  makePublic: isStaff,
  closeComments: staffOrCoachAuthor,
  closePoll: staffOrCoachAuthor,
});

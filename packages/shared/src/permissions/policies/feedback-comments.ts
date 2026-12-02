import { isLinkedGuardian, isSelf, isStaff } from '../athlete-access.js';
import {
  isActorUser,
  isFamilyOf,
  managesAssignment,
  reachesThread,
  type CommentRef,
  type FeedbackRef,
  type ThreadRef,
} from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';

const inThread: Rule<FeedbackRef> = (actor, feedback) => reachesThread(actor, feedback);

/**
 * Posts in the thread (DEV-172): the assignment's managers (M5-D8, staff included) and the
 * athlete themself; a linked guardian only while the athlete has no active login. An unknown
 * login state keeps the guardian read-only.
 */
const postInThread: Rule<ThreadRef> = (actor, thread) => {
  if (!reachesThread(actor, thread)) return false;
  const { athleteId } = thread;
  return (
    managesAssignment(actor, thread.assignment) ||
    isSelf(actor, athleteId) ||
    (isLinkedGuardian(actor, athleteId) && thread.athleteHasActiveLogin === false)
  );
};

/** A loaded comment: an object naming its author by a non-empty user id. */
const isLoadedComment = (resource: CommentRef | null | undefined): resource is CommentRef =>
  typeof resource?.comment === 'object' &&
  resource.comment !== null &&
  typeof resource.comment.authorUserId === 'string' &&
  resource.comment.authorUserId !== '';

/**
 * The author changes their own comment while they may still post in the thread. Someone who is
 * the athlete or a linked guardian writes as family, even when they also hold a staff role: once
 * a coach, management or admin comment follows theirs, it is locked (the service answers 409).
 * A deleted comment is never changed.
 */
const authorChanges: Rule<CommentRef> = (actor, resource) => {
  if (!isLoadedComment(resource) || !postInThread(actor, resource)) return false;
  const { comment } = resource;
  if (comment.deleted !== false || !isActorUser(actor, comment.authorUserId)) return false;
  return !isFamilyOf(actor, resource) || comment.staffRepliedAfter === false;
};

/** The author as above, or admin and management on any comment at any time. */
const deleteComment: Rule<CommentRef> = (actor, resource) => {
  if (!isLoadedComment(resource) || resource.comment.deleted !== false) return false;
  if (isStaff(actor) && reachesThread(actor, resource)) return true;
  return authorChanges(actor, resource);
};

/**
 * The comment thread under a sent answer (M5-D12, DEV-172). The resource is the loaded answer with
 * its athlete and assignment; it exists only once the answer is sent.
 *
 * - `read`: the assignment's managers (M5-D8) and the athlete's family.
 * - `post`: the managers and the athlete; a linked guardian only while the athlete has no active
 *   login.
 * - `edit`: the author only, while they may post; family authors only until a staff reply.
 * - `delete`: as `edit`, plus admin and management on any comment.
 */
export const feedbackCommentsPolicy = definePolicy('feedbackComments', {
  read: inThread,
  post: postInThread,
  edit: authorChanges,
  delete: deleteComment,
});

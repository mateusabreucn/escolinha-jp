import { isStaff } from '../athlete-access.js';
import {
  isActorUser,
  reachesThread,
  type FeedbackCommentRef,
  type FeedbackRef,
} from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';

const inThread: Rule<FeedbackRef> = (actor, feedback) => reachesThread(actor, feedback);

/** Staff any comment; the author their own while they can still reach the thread. */
const deleteComment: Rule<FeedbackCommentRef> = (actor, comment) => {
  if (!reachesThread(actor, comment?.feedback)) return false;
  return isStaff(actor) || isActorUser(actor, comment.authorUserId);
};

/**
 * The comment thread under a sent answer (M5-D12, D23). The resource is the loaded answer with
 * its athlete and assignment; it exists only once the answer is sent.
 *
 * - `read`, `post`: the assignment's managers (M5-D8) and the athlete's family.
 * - `delete`: a soft delete. Staff any comment; the author their own.
 */
export const feedbackCommentsPolicy = definePolicy('feedbackComments', {
  read: inThread,
  post: inThread,
  delete: deleteComment,
});

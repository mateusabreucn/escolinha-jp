import { isStaff } from '../athlete-access.js';
import { isActorUser } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';
import {
  isUsablePostComment,
  reachesPost,
  type PostCommentCreateRef,
  type PostCommentRef,
  type PostRef,
} from '../feed-access.js';

const readComments: Rule<PostRef> = (actor, post) => reachesPost(actor, post);

const createComment: Rule<PostCommentCreateRef> = (actor, post) =>
  typeof post?.commentsOpen === 'boolean' && post.commentsOpen === true && reachesPost(actor, post);

const updateComment: Rule<PostCommentRef> = (actor, ref) =>
  isUsablePostComment(ref) &&
  reachesPost(actor, ref) &&
  ref.comment.deleted === false &&
  isActorUser(actor, ref.comment.authorUserId);

const deleteComment: Rule<PostCommentRef> = (actor, ref) =>
  isUsablePostComment(ref) &&
  reachesPost(actor, ref) &&
  ref.comment.deleted === false &&
  (isStaff(actor) || isActorUser(actor, ref.comment.authorUserId));

/**
 * Post comments and moderation (M8 spec §4.1, M8-D10).
 *
 * - `read`: anyone who reaches the non-deleted post, even after comments are closed.
 * - `create`: anyone who reaches the non-deleted post while `commentsOpen` is true.
 * - `update`: the comment author only (never management/admin on another user's comment), while
 *   the comment is not deleted and the author reaches the post.
 * - `delete`: management and admin on any non-deleted comment, or the comment author on their own.
 */
export const postCommentsPolicy = definePolicy('postComments', {
  read: readComments,
  create: createComment,
  update: updateComment,
  delete: deleteComment,
});

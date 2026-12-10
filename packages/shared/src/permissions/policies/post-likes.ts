import { definePolicy, type Rule } from '../define-policy.js';
import { reachesPost, type PostRef } from '../feed-access.js';

const setLike: Rule<PostRef> = (actor, post) => reachesPost(actor, post);

/**
 * Post likes (M8 spec §4.1, M8-D9). Anyone who reaches the non-deleted post may like or unlike it.
 */
export const postLikesPolicy = definePolicy('postLikes', {
  set: setLike,
});

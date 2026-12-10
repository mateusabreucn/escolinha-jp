import { isStaff } from '../athlete-access.js';
import { definePolicy, type Rule } from '../define-policy.js';
import {
  coachAllowsTargetsAndFlags,
  reachesPost,
  staffOrCoachAuthor,
  type PostRef,
} from '../feed-access.js';

const readImage: Rule<PostRef> = (actor, post) => reachesPost(actor, post);
const manageImage: Rule<PostRef> = (actor, post) => {
  if (!staffOrCoachAuthor(actor, post)) return false;
  if (isStaff(actor)) return true;
  return coachAllowsTargetsAndFlags(actor, post.targets, {}, post.scope);
};

/**
 * Post images (M8 spec §4.1, M8-D6).
 *
 * - `upload`, `remove`: management and admin on any non-deleted post; coaches on their own
 *   non-deleted posts whose current targets stay inside M8-D3.
 * - `read`: anyone who reaches the non-deleted post (404 otherwise).
 */
export const postImagesPolicy = definePolicy('postImages', {
  upload: manageImage,
  remove: manageImage,
  read: readImage,
});

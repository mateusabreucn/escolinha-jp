import { isStaff } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * The enrollment queue (M4 spec §4.2). Staff only: before approval nobody else, the family
 * included, sees an enrollment or its files (M4-D3). The public submission is a public route and
 * has no action here.
 *
 * - `list`, `read`: the queue and one enrollment, its files included.
 * - `update`: edit the snapshot while `pending` or `in_review` (M4-D11).
 * - `review`: start the review, reject, preview and approve.
 */
export const enrollmentsPolicy = definePolicy('enrollments', {
  list: isStaff,
  read: isStaff,
  update: isStaff,
  review: isStaff,
});

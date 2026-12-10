import { isStaff } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * Uniform loans management (M8 spec §4.1, M8-D18, M8-D20). Management and admin only; coaches
 * never see or manage loans. Family reads of an athlete's own loans live in `athleteLoans`.
 */
export const loansPolicy = definePolicy('loans', {
  create: isStaff,
  return: isStaff,
  markLost: isStaff,
  list: isStaff,
});

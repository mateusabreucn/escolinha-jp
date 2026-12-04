import { isStaff } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * Closed attendance months (M6-D11, D12): management and admin reopen one with a reason and close
 * the reopening. Whether the month is closed or already reopened is the service's (409).
 */
export const attendanceMonthsPolicy = definePolicy('attendanceMonths', {
  reopen: isStaff,
  close: isStaff,
});

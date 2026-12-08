import { definePolicy } from '../define-policy.js';

/**
 * The caller's own ICS link (M7-D13): every signed-in user. The routes act on the caller only
 * (`/me/calendar-feed`), so the rule takes no resource; the service refuses inactive users.
 */
export const calendarFeedPolicy = definePolicy('calendarFeed', {
  manage: () => true,
});

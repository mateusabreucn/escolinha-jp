import { staffFamilyOrCoachOfAthlete } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * One athlete's agenda events (`GET /athletes/:id/events`, M7-D14). `read`: management, admin,
 * the athlete, linked guardians and a coach of the athlete (M5-D1). Which events appear is the
 * visibility of `events.read`.
 */
export const athleteEventsPolicy = definePolicy('athleteEvents', {
  read: staffFamilyOrCoachOfAthlete,
});

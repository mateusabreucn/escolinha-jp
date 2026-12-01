import { staffFamilyOrCoachOfAthlete } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * One athlete's training week (`GET /athletes/:id/week`, M5-D20). `read`: staff, the athlete
 * themself, linked guardians and a coach on an athlete they coach (M5-D1).
 */
export const athleteWeekPolicy = definePolicy('athleteWeek', {
  read: staffFamilyOrCoachOfAthlete,
});

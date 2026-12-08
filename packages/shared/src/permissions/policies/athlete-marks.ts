import { staffFamilyOrCoachOfAthlete, staffOrFamilyOfAthlete } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * One athlete's records, marks, speed and charts (M7 spec §4.1, M7-D26, D28).
 *
 * - `read`: management, admin, the athlete, linked guardians, a coach of the athlete (M5-D1).
 *   Any coach reads one event's results through `competitionResults.readEvent` instead.
 * - `setHighlights`: management, admin, the athlete, linked guardians. Never a coach.
 */
export const athleteMarksPolicy = definePolicy('athleteMarks', {
  read: staffFamilyOrCoachOfAthlete,
  setHighlights: staffOrFamilyOfAthlete,
});

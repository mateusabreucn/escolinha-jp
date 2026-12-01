import { staffFamilyOrCoachOfAthlete, staffOrFamilyOfAthlete } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * Health tier: blood type, allergies, medical notes (system spec §3.3). Its own actions and
 * routes, never mixed into the profile (M4-D15). Staff, the athlete themself and linked
 * guardians read and edit; a coach reads it for the athletes they coach (M5-D1), never edits.
 */
export const athleteHealthPolicy = definePolicy('athleteHealth', {
  read: staffFamilyOrCoachOfAthlete,
  update: staffOrFamilyOfAthlete,
});

import { staffOrFamilyOfAthlete } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * Health tier: blood type, allergies, medical notes (system spec §3.3). Its own actions and
 * routes, never mixed into the profile (M4-D15). Staff, the athlete themself and linked
 * guardians read and edit. Coaches get none in M4; M5 adds "read for athletes in their groups"
 * (M4-D7).
 */
export const athleteHealthPolicy = definePolicy('athleteHealth', {
  read: staffOrFamilyOfAthlete,
  update: staffOrFamilyOfAthlete,
});

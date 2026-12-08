import { staffFamilyOrCoachOfAthlete, staffOrFamilyOfAthlete } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * Athlete CBAt data (M7 spec §4.1, M7-D30): CBAt number, inscription validity, SUS card number.
 *
 * - `read`: management, admin, the athlete, linked guardians, a coach of the athlete (M5-D1).
 * - `readSusCardNumber`: the SUS card number follows the CPF's rule. Management, admin, the
 *   athlete, linked guardians; never a coach. A response without it is the coach view.
 * - `update`: management, admin, the athlete, linked guardians.
 */
export const athleteCbatPolicy = definePolicy('athleteCbat', {
  read: staffFamilyOrCoachOfAthlete,
  readSusCardNumber: staffOrFamilyOfAthlete,
  update: staffOrFamilyOfAthlete,
});

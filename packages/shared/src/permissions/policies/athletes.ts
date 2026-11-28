import { isStaff, staffOnAthlete, staffOrFamilyOfAthlete } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * The athlete profile: personal and sport data (M4 spec §4.2, M4-D16). Health and socioeconomic
 * data have their own policies (`athleteHealth`, `athleteSocioeconomic`, M4-D15).
 *
 * - `list`: the "Atletas" list, every athlete. Staff only.
 * - `read`, `update`, `updatePhoto`: staff, the athlete themself and linked guardians. `update`
 *   covers personal data except CPF and birth date, contact, address, school and sizes.
 * - `updateLocked`: CPF and birth date, once registered. Staff only.
 * - `manageSport`: level, modalities and status. Staff only.
 * - `readHistory`: level, modality and status history. Staff only.
 */
export const athletesPolicy = definePolicy('athletes', {
  list: isStaff,
  read: staffOrFamilyOfAthlete,
  update: staffOrFamilyOfAthlete,
  updatePhoto: staffOrFamilyOfAthlete,
  updateLocked: staffOnAthlete,
  manageSport: staffOnAthlete,
  readHistory: staffOnAthlete,
});

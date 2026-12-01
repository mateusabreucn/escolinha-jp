import {
  athleteIdOf,
  isLinkedGuardian,
  isSelf,
  isCoach,
  isStaff,
  staffFamilyOrCoachOfAthlete,
  staffOnAthlete,
  staffOrFamilyOfAthlete,
  type AthleteRef,
} from '../athlete-access.js';
import type { Actor } from '../types.js';
import { definePolicy, type Rule } from '../define-policy.js';

/**
 * The loaded athlete plus whether they are a minor today in Rio Verde (`isMinorOn`), computed by
 * the caller from the stored birth date. Anything but `minor: false` counts as a minor.
 */
export interface AthleteAgeRef extends AthleteRef {
  minor: boolean;
}

/** Staff or the athlete themself; never a guardian (M4-D23: M4-D22 trusts `contact_email`). */
const staffOrSelf: Rule<AthleteRef> = (actor, resource) => {
  const athleteId = athleteIdOf(resource);
  if (athleteId === null) return false;
  return isStaff(actor) || isSelf(actor, athleteId);
};

/**
 * Staff and linked guardians always; the athlete themself only as an adult (M4-D23, LGPD art. 14).
 */
const mayGrantImageConsent: Rule<AthleteAgeRef> = (actor, resource) => {
  const athleteId = athleteIdOf(resource);
  if (athleteId === null) return false;
  if (isStaff(actor) || isLinkedGuardian(actor, athleteId)) return true;
  return isSelf(actor, athleteId) && resource.minor === false;
};

/**
 * The athlete profile: personal and sport data (M4 spec §4.2, M4-D16). Health and socioeconomic
 * data have their own policies (`athleteHealth`, `athleteSocioeconomic`, M4-D15).
 *
 * - `list`: the "Atletas" list, every athlete. Staff only.
 * - `pick`: the slim athlete picker (name, category, level, modalities) used to add anyone to a
 *   group (M5-D2). Staff and coaches; it spans every athlete, so it takes none.
 * - `read`: staff, the athlete themself, linked guardians, and a coach on an athlete they coach
 *   (M5-D1; the coach's response leaves out CPF and RG).
 * - `update`, `updatePhoto`: staff, the athlete themself and linked guardians. `update` covers
 *   personal data except CPF and birth date, contact, address, school and sizes.
 * - `updateLocked`: CPF and birth date, once registered. Staff only.
 * - `updateContactEmail`: the contact email. Staff and the athlete themself (M4-D23).
 * - `grantImageConsent`: setting image consent to yes. Staff, linked guardians, and the athlete
 *   themself only when adult (M4-D23). Withdrawing consent only needs `update`.
 * - `manageSport`: level, modalities and status. Staff only.
 * - `readHistory`: level, modality and status history. Staff only, never a coach (M5-D1).
 * - `invite`: send the athlete their own login invite (M4-D24; the service refuses a minor).
 *   Staff only.
 */
export const athletesPolicy = definePolicy('athletes', {
  list: isStaff,
  pick: (actor: Actor) => isStaff(actor) || isCoach(actor),
  read: staffFamilyOrCoachOfAthlete,
  update: staffOrFamilyOfAthlete,
  updatePhoto: staffOrFamilyOfAthlete,
  updateLocked: staffOnAthlete,
  updateContactEmail: staffOrSelf,
  grantImageConsent: mayGrantImageConsent,
  manageSport: staffOnAthlete,
  readHistory: staffOnAthlete,
  invite: staffOnAthlete,
});

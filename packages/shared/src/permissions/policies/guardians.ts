import { staffOnAthlete, staffOrFamilyOfAthlete } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * An athlete's guardians (the "Responsáveis" tab). The resource is the athlete the links belong
 * to.
 *
 * - `read`: staff, the athlete themself and linked guardians.
 * - `manage`: link, edit and unlink guardians. Staff only (M4-D16).
 * - `invite`: send a guardian a login invite. Staff only.
 */
export const guardiansPolicy = definePolicy('guardians', {
  read: staffOrFamilyOfAthlete,
  manage: staffOnAthlete,
  invite: staffOnAthlete,
});

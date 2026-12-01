import { staffFamilyOrCoachOfAthlete, staffOnAthlete } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * An athlete's guardians (the "Responsáveis" tab). The resource is the athlete the links belong
 * to.
 *
 * - `read`: staff, the athlete themself, linked guardians, and a coach on an athlete they coach
 *   (M5-D1: names and phones only, to reach a family at training time).
 * - `manage`: link, edit and unlink guardians. Staff only (M4-D16).
 * - `invite`: send a guardian a login invite. Staff only.
 */
export const guardiansPolicy = definePolicy('guardians', {
  read: staffFamilyOrCoachOfAthlete,
  manage: staffOnAthlete,
  invite: staffOnAthlete,
});

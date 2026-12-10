import { staffOrFamilyOfAthlete } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * One athlete's uniform loans (`GET /athletes/:id/loans`, M8 spec §4.1, M8-D20).
 *
 * - `read`: management, admin, the athlete themself and linked guardians. Never a coach, and
 *   never another family (404).
 */
export const athleteLoansPolicy = definePolicy('athleteLoans', {
  read: staffOrFamilyOfAthlete,
});

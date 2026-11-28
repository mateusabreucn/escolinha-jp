import { staffOrFamilyOfAthlete } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * Socioeconomic tier (system spec §3.3): staff, the athlete themself and linked guardians read
 * and edit. **Never coaches**, in any milestone: unlike health, M5 adds no coach rule here. A
 * coach who is also a linked guardian sees their own child's data as a guardian.
 */
export const athleteSocioeconomicPolicy = definePolicy('athleteSocioeconomic', {
  read: staffOrFamilyOfAthlete,
  update: staffOrFamilyOfAthlete,
});

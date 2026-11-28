import { isStaff, staffOrFamilyOfAthlete } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * An athlete's digital folder (system spec §3.3, M4 spec §4.2).
 *
 * - `read`, `upload`: staff, the athlete themself and linked guardians, on that athlete. A file
 *   download checks `read` against the athlete its `athlete_documents` row belongs to (M4-D21).
 * - `review`: the review queue, approving and requesting a resubmission. Staff only; the queue
 *   spans every athlete, so the rule takes no resource.
 */
export const documentsPolicy = definePolicy('documents', {
  read: staffOrFamilyOfAthlete,
  upload: staffOrFamilyOfAthlete,
  review: isStaff,
});

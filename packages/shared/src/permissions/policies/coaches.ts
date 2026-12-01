import { isCoach, isStaff } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';
import type { Actor } from '../types.js';

/** `list`: active users with the coach role, to pick a group's coaches. Staff and coaches. */
export const coachesPolicy = definePolicy('coaches', {
  list: (actor: Actor) => isStaff(actor) || isCoach(actor),
});

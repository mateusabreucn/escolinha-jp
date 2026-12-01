import { isCoach, isStaff } from '../athlete-access.js';
import { coachesGroup, isUsableGroup, type GroupRef } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';
import type { Actor } from '../types.js';

const staffOrCoach = (actor: Actor) => isStaff(actor) || isCoach(actor);

/** Staff or any coach, on a loaded group. */
const readGroup: Rule<GroupRef> = (actor, group) => isUsableGroup(group) && staffOrCoach(actor);

/** Staff, or a current coach of this group (lead or assistant). */
const manageGroup: Rule<GroupRef> = (actor, group) =>
  isUsableGroup(group) && (isStaff(actor) || coachesGroup(actor, group));

/** Staff, or the group's current lead. */
const leadGroup: Rule<GroupRef> = (actor, group) =>
  isUsableGroup(group) && (isStaff(actor) || coachesGroup(actor, group, 'lead'));

/**
 * Groups (M5-D3, M5 spec §4.1). The resource is the loaded group with its coaches.
 *
 * - `list`, `create`: staff and any coach (a coach who creates a group becomes its lead).
 * - `read`: staff and any coach, on every group.
 * - `update`, `manageCoaches`, `manageMembers`: staff and the group's coaches.
 * - `deactivate`: deactivating and reactivating. Staff and the group's lead.
 */
export const groupsPolicy = definePolicy('groups', {
  list: staffOrCoach,
  create: staffOrCoach,
  read: readGroup,
  update: manageGroup,
  manageCoaches: manageGroup,
  manageMembers: manageGroup,
  deactivate: leadGroup,
});

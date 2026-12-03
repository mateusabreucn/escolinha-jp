import { isCoach, isStaff } from '../athlete-access.js';
import { coachesGroup, isUsableGroup, type GroupRef } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';
import type { Actor } from '../types.js';

const staffOrCoach = (actor: Actor) => isStaff(actor) || isCoach(actor);

/** Staff or any coach, on a loaded group. */
const readGroup: Rule<GroupRef> = (actor, group) => isUsableGroup(group) && staffOrCoach(actor);

/** Staff, or a current coach of this group. Lead and assistant no longer differ (DEV-181). */
const manageGroup: Rule<GroupRef> = (actor, group) =>
  isUsableGroup(group) && (isStaff(actor) || coachesGroup(actor, group));

/** Any user with the coach role, on a loaded group: they add themselves to it (DEV-181). */
const assumeGroup: Rule<GroupRef> = (actor, group) => isUsableGroup(group) && isCoach(actor);

/**
 * Groups (M5-D3, M5 spec §4.1). The resource is the loaded group with its coaches.
 *
 * - `list`, `create`: staff and any coach (a coach who creates a group becomes one of its coaches).
 * - `read`: staff and any coach, on every group.
 * - `update`, `manageCoaches`, `manageMembers`, `deactivate` (deactivating and reactivating):
 *   staff and every coach of the group. Lead and assistant no longer differ (DEV-181).
 * - `assume`: any user with the coach role adds themself to the group ("assumir o grupo"), never
 *   anyone else. Management without the coach role cannot: they use `manageCoaches`.
 */
export const groupsPolicy = definePolicy('groups', {
  list: staffOrCoach,
  create: staffOrCoach,
  read: readGroup,
  update: manageGroup,
  manageCoaches: manageGroup,
  manageMembers: manageGroup,
  deactivate: manageGroup,
  assume: assumeGroup,
});

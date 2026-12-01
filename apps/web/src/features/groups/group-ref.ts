import type { Group } from '@escolinha/api-client';
import type { Actor, GroupRef } from '@escolinha/shared';

/**
 * The loaded group as the permission rules want it: each coach by user id and role, exactly as the
 * API builds it (`groups.service.ts`), so `can(actor, 'groups.update', groupRefOf(group))` answers
 * the same as the server. Coaches who lost the role stay in the list, as they do on the API side.
 */
export function groupRefOf(group: Pick<Group, 'id' | 'coaches'>): GroupRef {
  return {
    groupId: group.id,
    coaches: group.coaches.map(({ userId, role }) => ({ userId, role })),
  };
}

/** True when the actor is a current coach of the group, as lead or assistant. */
export function isMyGroup(actor: Actor | null, group: Pick<Group, 'coaches'>): boolean {
  if (!actor) return false;
  return group.coaches.some((coach) => coach.active && coach.userId === actor.userId);
}

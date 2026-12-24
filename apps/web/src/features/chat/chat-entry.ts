import type { CurrentUser, CurrentUserWithContexts } from '@escolinha/api-client';
import { isCoach, isStaff } from '@escolinha/shared';
import { toActor } from '@/features/auth/use-current-actor';

export interface ChatAthlete {
  id: string;
  fullName: string;
}

/** Where the button leads: to a list (with a search for whoever may have many) or to one conversation. */
export type ChatEntry = { kind: 'list'; search: boolean } | { kind: 'one'; athlete: ChatAthlete };

/**
 * Who has the chat button: whoever has a conversation or may start one. Staff read every
 * conversation, a coach the ones of their athletes, a family their own. The API decides what each
 * one really sees.
 */
export function chatEntryOf(
  user: CurrentUser & Partial<Pick<CurrentUserWithContexts, 'actingFor' | 'coachedAthleteCount'>>,
): ChatEntry | null {
  const actor = toActor(user);
  if (isStaff(actor) || (isCoach(actor) && (user.coachedAthleteCount ?? 0) > 0)) {
    return { kind: 'list', search: true };
  }
  const family = new Set([...user.derived.athleteIds, ...user.derived.guardianOfAthleteIds]);
  if (family.size === 0) return null;
  const only = user.actingFor?.find(({ athleteId }) => family.has(athleteId));
  if (family.size === 1 && only) {
    return { kind: 'one', athlete: { id: only.athleteId, fullName: only.fullName } };
  }
  return { kind: 'list', search: false };
}

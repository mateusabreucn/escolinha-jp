import { EVENT_ACCESS, type EventAccess } from '../events/labels.js';
import { MARK_AUTHORS, type MarkAuthor } from '../marks/labels.js';
import { athleteIdOf, isCoach, isStaff, type AthleteRef } from './athlete-access.js';
import { isFamilyOf, isList } from './coach-access.js';
import type { Actor } from './types.js';

// Event, competition and marks rules (M7 spec §4.1). Time windows (until the start, after the
// last day, cancelled) are business rules in `events/windows.ts` and answer 409 in the service;
// these rules only decide who.

/**
 * A loaded event. `participantAthleteIds` = the athletes the actor acts for (self or linked) that
 * have a participation in it, loaded by the service per actor; the rule still checks the family
 * relation of each id.
 */
export interface EventRef {
  eventId: string;
  access: EventAccess;
  cancelled: boolean;
  participantAthleteIds: readonly string[];
}

/** An athlete on a loaded event before any participation exists (joining, M7-D5). */
export interface EventAthleteRef extends AthleteRef {
  eventId: string;
  access: EventAccess;
}

/** A loaded participation: its athlete, its event and the event's access. */
export interface ParticipationRef extends EventAthleteRef {
  participationId: string;
}

/** A loaded competition result and who entered it (M7-D18). */
export interface ResultRef extends ParticipationRef {
  enteredAs: MarkAuthor;
}

/** A loaded manual personal mark and who entered it (M7-D19). */
export interface PersonalMarkRef extends AthleteRef {
  enteredAs: MarkAuthor;
}

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value !== '';

const isEventAccess = (value: unknown): value is EventAccess =>
  (EVENT_ACCESS as readonly unknown[]).includes(value);

const isMarkAuthor = (value: unknown): value is MarkAuthor =>
  (MARK_AUTHORS as readonly unknown[]).includes(value);

/** Management, admin and every current coach: they see every event (M7-D3, D4). */
export const isEventStaff = (actor: Actor): boolean => isStaff(actor) || isCoach(actor);

/** A loaded event with an id, a known access, a cancelled flag and a real participant list. */
export function isUsableEvent(event: EventRef | null | undefined): event is EventRef {
  return (
    isNonEmptyString(event?.eventId) &&
    isEventAccess(event.access) &&
    typeof event.cancelled === 'boolean' &&
    isList(event.participantAthleteIds)
  );
}

/** One of the event's participants (as loaded for this actor) is the actor or a linked athlete. */
export const hasFamilyParticipation = (actor: Actor, event: EventRef): boolean =>
  event.participantAthleteIds.some((athleteId) => isFamilyOf(actor, { athleteId }));

/**
 * Who sees an event (M7-D4): staff and every coach see all; everyone signed in sees an open one;
 * an exclusive one only the family of a participant. For anyone else it does not exist (404).
 */
export function readsEvent(actor: Actor, event: EventRef | null | undefined): boolean {
  if (!isUsableEvent(event)) return false;
  if (isEventStaff(actor) || event.access === 'open') return true;
  return hasFamilyParticipation(actor, event);
}

export function isUsableEventAthlete(
  target: EventAthleteRef | null | undefined,
): target is EventAthleteRef {
  return (
    athleteIdOf(target) !== null &&
    isNonEmptyString(target?.eventId) &&
    isEventAccess(target.access)
  );
}

export function isUsableParticipation(
  participation: ParticipationRef | null | undefined,
): participation is ParticipationRef {
  return isUsableEventAthlete(participation) && isNonEmptyString(participation?.participationId);
}

/** A participation whose author is known: a row with no or an unknown `enteredAs` is untouchable. */
export function isUsableResult(result: ResultRef | null | undefined): result is ResultRef {
  return isUsableParticipation(result) && isMarkAuthor(result?.enteredAs);
}

export function isUsablePersonalMark(
  mark: PersonalMarkRef | null | undefined,
): mark is PersonalMarkRef {
  return athleteIdOf(mark) !== null && isMarkAuthor(mark?.enteredAs);
}

/**
 * How the actor answers an RSVP (M7-D7): `staff` (management, admin, any coach; on behalf, at any
 * time, audited) before `family` (the athlete or a linked guardian; until the start, not audited),
 * or `null` when they may not answer. Roles add up: a coach who is also the guardian answers as
 * staff. The service passes the answer to `rsvpProblem`.
 */
export function rsvpAnswersAs(
  actor: Actor,
  participation: ParticipationRef | null | undefined,
): 'staff' | 'family' | null {
  if (!isUsableParticipation(participation)) return null;
  if (isEventStaff(actor)) return 'staff';
  return isFamilyOf(actor, participation) ? 'family' : null;
}

import { isMinorOn } from '../athletes/age.js';
import { eventFirstDay, type Instant } from './days.js';
import type { DisciplineKind } from '../marks/labels.js';
import type { EventAccess, ParticipationWarning, Rsvp } from './labels.js';

/**
 * Whether a participation goes into the frozen list of a roll call (M7-D33): on an open event only
 * who said yes, on an exclusive one everyone who did not say no. The access is the one at the
 * moment of opening.
 */
export function rollCallExpected(access: EventAccess, rsvp: Rsvp): boolean {
  return access === 'open' ? rsvp === 'yes' : rsvp !== 'no';
}

/**
 * Under 18 on the event's start date. An athlete without a stored birth date counts as a minor,
 * as in the digital folder (M4-D23): a trip never skips the term for want of a date.
 */
export function minorOnEventStart(event: { startsAt: Instant }, birthDate: string | null): boolean {
  return birthDate === null || isMinorOn(birthDate, eventFirstDay(event));
}

/** Required for an athlete under 18 on the event's start date who did not say no (M7-D11). */
export function travelAuthorizationRequired(
  event: { requiresTravelAuthorization: boolean; startsAt: Instant },
  birthDate: string | null,
  rsvp: Rsvp,
): boolean {
  return event.requiresTravelAuthorization && rsvp !== 'no' && minorOnEventStart(event, birthDate);
}

/** The categories with a cap on individual disciplines per competition (N12 §4º–§6º). */
const CAPPED_CATEGORY_CODES: readonly string[] = ['u14', 'u16'];
const MAX_CAPPED_INDIVIDUAL_DISCIPLINES = 3;

/**
 * Warnings on the disciplines of a participation, never a block (M7-D9): a Sub-14 or Sub-16
 * athlete (by the seeded category code, in the event's year) in more than 3 individual
 * disciplines. Relays and combined events do not count.
 */
export function participationWarnings(
  categoryCode: string | null,
  disciplineKinds: readonly DisciplineKind[],
): ParticipationWarning[] {
  if (categoryCode === null || !CAPPED_CATEGORY_CODES.includes(categoryCode)) return [];
  const individual = disciplineKinds.filter((kind) => kind === 'individual').length;
  return individual > MAX_CAPPED_INDIVIDUAL_DISCIPLINES
    ? ['individual_disciplines_over_limit']
    : [];
}

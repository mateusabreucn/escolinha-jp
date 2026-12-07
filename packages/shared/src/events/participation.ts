import { isMinorOn } from '../athletes/age.js';
import { eventFirstDay, type Instant } from './days.js';
import type { EventAccess, Rsvp } from './labels.js';

/**
 * Whether a participation goes into the frozen list of a roll call (M7-D33): on an open event only
 * who said yes, on an exclusive one everyone who did not say no. The access is the one at the
 * moment of opening.
 */
export function rollCallExpected(access: EventAccess, rsvp: Rsvp): boolean {
  return access === 'open' ? rsvp === 'yes' : rsvp !== 'no';
}

/** Required for an athlete under 18 on the event's start date who did not say no (M7-D11). */
export function travelAuthorizationRequired(
  event: { requiresTravelAuthorization: boolean; startsAt: Instant },
  birthDate: string,
  rsvp: Rsvp,
): boolean {
  return (
    event.requiresTravelAuthorization && rsvp !== 'no' && isMinorOn(birthDate, eventFirstDay(event))
  );
}

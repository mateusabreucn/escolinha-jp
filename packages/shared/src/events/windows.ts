import type { AthleteStatus } from '../athletes/labels.js';
import { localDay } from '../dates/rio-verde-date.js';
import { eventFirstDay, eventLastDayEnded, eventStarted, type Instant } from './days.js';
import type { EventAccess } from './labels.js';

interface WindowEvent {
  startsAt: Instant;
  cancelledAt: Instant | null;
}

/**
 * Why an answer is refused, or `null` (M7-D7): the athlete and guardians answer until the start,
 * staff (management, admin, any coach) at any time, nobody on a cancelled event.
 */
export function rsvpProblem(
  event: WindowEvent,
  by: 'family' | 'staff',
  now: Date,
): 'event_cancelled' | 'event_started' | null {
  if (event.cancelledAt !== null) return 'event_cancelled';
  if (by === 'family' && eventStarted(event, now)) return 'event_started';
  return null;
}

/**
 * Why a family cannot join, or `null` (M7-D5). `event_not_open` is not an API code: the API answers
 * 404 for an exclusive event before asking (M7-D4).
 */
export function joinProblem(
  event: WindowEvent & { access: EventAccess },
  athleteStatus: AthleteStatus,
  now: Date,
): 'event_not_open' | 'event_cancelled' | 'event_started' | 'athlete_inactive' | null {
  if (event.access !== 'open') return 'event_not_open';
  if (event.cancelledAt !== null) return 'event_cancelled';
  if (eventStarted(event, now)) return 'event_started';
  if (athleteStatus === 'inactive') return 'athlete_inactive';
  return null;
}

/** "Conta na frequência" may change until the end of the event's last day (M7-D32). */
export function attendanceToggleOpen(event: { endsAt: Instant }, now: Date): boolean {
  return !eventLastDayEnded(event, now);
}

/** Results open from the event's first Rio Verde day, even before the start instant (M7-D17). */
export function resultsOpen(event: { startsAt: Instant }, now: Date): boolean {
  return localDay(now) >= eventFirstDay(event);
}

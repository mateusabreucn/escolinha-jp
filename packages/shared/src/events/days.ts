import { localDay, startOfLocalDay } from '../dates/rio-verde-date.js';

/** A moment as the database (`Date`) or JSON (ISO 8601 with a zone) gives it. */
export type Instant = Date | string;

/** Most Rio Verde calendar days from an event's first day to its last, both counted (M7-D2). */
export const MAX_EVENT_DAYS = 14;

const DAY_MS = 86_400_000;

/** `day` (`YYYY-MM-DD`) plus `count` calendar days. */
const addDays = (day: string, count: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);

/** The Rio Verde day an event starts on. */
export function eventFirstDay(event: { startsAt: Instant }): string {
  return localDay(new Date(event.startsAt));
}

/**
 * The Rio Verde day an event ends on. An end at exactly 00:00 closes the day before: a party from
 * 20:00 to 00:00 has one day (DEV-218 review). Never before the first day, since an event ends
 * after it starts: an end at 00:00 means the event started on an earlier day.
 */
export function eventLastDay(event: { endsAt: Instant }): string {
  const end = new Date(event.endsAt);
  const day = localDay(end);
  return end.getTime() === startOfLocalDay(day).getTime() ? addDays(day, -1) : day;
}

function dayCount(event: { startsAt: Instant; endsAt: Instant }): number {
  const first = Date.parse(`${eventFirstDay(event)}T00:00:00Z`);
  const last = Date.parse(`${eventLastDay(event)}T00:00:00Z`);
  return (last - first) / DAY_MS + 1;
}

/** Every Rio Verde day of an event (`YYYY-MM-DD`), first to last: one roll call each. */
export function eventDays(event: { startsAt: Instant; endsAt: Instant }): string[] {
  const first = eventFirstDay(event);
  return Array.from({ length: dayCount(event) }, (_, index) => addDays(first, index));
}

export function eventTooLong(event: { startsAt: Instant; endsAt: Instant }): boolean {
  return dayCount(event) > MAX_EVENT_DAYS;
}

/** From the start instant on, the event has started. */
export function eventStarted(event: { startsAt: Instant }, now: Date): boolean {
  return now.getTime() >= new Date(event.startsAt).getTime();
}

/** From 00:00 after the event's last Rio Verde day on, that day is over. */
export function eventLastDayEnded(event: { endsAt: Instant }, now: Date): boolean {
  return now >= startOfLocalDay(addDays(eventLastDay(event), 1));
}

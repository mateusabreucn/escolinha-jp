import { eventFirstDay, eventLastDay } from '@escolinha/shared';
import { formatDay } from '@/lib/format-day';

/** A date and a time as a clock in Rio Verde shows them: what the form holds. */
export interface WallTime {
  date: string;
  time: string;
}

const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function wallTimeOf(instant: string | number): WallTime {
  const part = Object.fromEntries(
    clock.formatToParts(new Date(instant)).map((p) => [p.type, p.value]),
  );
  return { date: `${part.year}-${part.month}-${part.day}`, time: `${part.hour}:${part.minute}` };
}

/** How far the Rio Verde clock is from UTC at an instant, whatever the device's time zone. */
function offsetAt(instant: number): number {
  const { date, time } = wallTimeOf(instant);
  return Date.parse(`${date}T${time}:00Z`) - instant;
}

/** The instant (ISO 8601) at which the Rio Verde clock shows `date` and `time`. */
export function instantOf(date: string, time: string): string {
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  // The second pass settles the days on which the offset changed (summer time, until 2019).
  const guess = asUtc - offsetAt(asUtc);
  return new Date(asUtc - offsetAt(guess)).toISOString();
}

export function addHours({ date, time }: WallTime, hours: number): WallTime {
  return wallTimeOf(Date.parse(instantOf(date, time)) + hours * 3_600_000);
}

/** One day with its two times, or both ends of an event that spans several days. */
export function eventPeriod(startsAt: string, endsAt: string): string {
  const start = wallTimeOf(startsAt);
  const end = wallTimeOf(endsAt);
  // An end at 00:00 closes the day before (a party from 20:00 to 00:00 has one day).
  if (eventFirstDay({ startsAt }) === eventLastDay({ endsAt })) {
    return `${formatDay(start.date)}, ${start.time} às ${end.time}`;
  }
  return `${formatDay(start.date)} ${start.time} a ${formatDay(end.date)} ${end.time}`;
}

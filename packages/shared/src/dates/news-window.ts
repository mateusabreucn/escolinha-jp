import { localDay } from './rio-verde-date.js';

/** How far back the news badges look, in Rio Verde calendar days (M10 D2, DEV-178). */
export const NEWS_DAYS_BEHIND = 14;
/** How far ahead the news badges look, in Rio Verde calendar days. */
export const NEWS_DAYS_AHEAD = 7;

const DAY_MS = 86_400_000;

/** A calendar day (`YYYY-MM-DD`) `count` days later, or earlier when negative. */
export function addDays(day: string, count: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The days the news badges count: the last 14 days and the next 7 around the Rio Verde day at
 * `now`, both ends included (`YYYY-MM-DD`).
 */
export function newsWindow(now: Date): { from: string; to: string } {
  const today = localDay(now);
  return { from: addDays(today, -NEWS_DAYS_BEHIND), to: addDays(today, NEWS_DAYS_AHEAD) };
}

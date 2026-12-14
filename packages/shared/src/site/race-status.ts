import { localDay } from '../dates/rio-verde-date.js';

export const SITE_RACE_STATUSES = ['open', 'soon', 'closed'] as const;
export type SiteRaceStatus = (typeof SITE_RACE_STATUSES)[number];

/**
 * How a race card reads (M9-D2): `closed` once its day has passed in Rio Verde ("Encerrada", no
 * button); otherwise `open` with a registration link ("Inscreva-se") and `soon` without one
 * ("Inscrições em breve"). The race day itself is not past yet.
 */
export function siteRaceStatus(
  race: { raceDate: string; registrationUrl: string | null },
  now: Date,
): SiteRaceStatus {
  if (race.raceDate < localDay(now)) return 'closed';
  return race.registrationUrl ? 'open' : 'soon';
}

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/**
 * A calendar day (`YYYY-MM-DD`) moved by whole years, keeping the month and day. 29 February moves
 * to 28 February in a year that has no 29th.
 */
export function moveRaceDateByYears(day: string, years: number): string {
  const year = Number(day.slice(0, 4)) + years;
  const monthAndDay = day.slice(5);
  const moved = monthAndDay === '02-29' && !isLeapYear(year) ? '02-28' : monthAndDay;
  return `${String(year).padStart(4, '0')}-${moved}`;
}

import { z } from 'zod';
import { monthOf } from './month.js';

/** Most days one justification covers, both ends included (M6-D14). */
export const MAX_JUSTIFICATION_PERIOD_DAYS = 31;
/** How far after today a justification may end (M6-D14). */
export const MAX_JUSTIFICATION_DAYS_AHEAD = 60;

export type JustificationPeriodError =
  'invalid_date' | 'to_before_from' | 'period_too_long' | 'too_far_ahead' | 'month_closed';

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` naming a day that exists. */
const isCalendarDate = (date: string) => z.iso.date().safeParse(date).success;

/** Whole days from one calendar date to another. */
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY_MS;

const isTooLong = (from: string, to: string) =>
  daysBetween(from, to) + 1 > MAX_JUSTIFICATION_PERIOD_DAYS;

/**
 * The months (`YYYY-MM`) a period touches: the ones whose state the caller must look up to build
 * `openMonths`. Empty for a period that is refused anyway (impossible dates, reversed or too long),
 * so a hostile range never turns into thousands of lookups.
 */
export function justificationPeriodMonths(from: string, to: string): string[] {
  if (!isCalendarDate(from) || !isCalendarDate(to) || to < from || isTooLong(from, to)) return [];
  const months: string[] = [];
  const first = Date.parse(from);
  for (let day = 0; day <= daysBetween(from, to); day += 1) {
    const month = monthOf(new Date(first + day * DAY_MS).toISOString().slice(0, 10));
    if (months.at(-1) !== month) months.push(month);
  }
  return months;
}

/**
 * Why a justification period is refused (M6-D14); empty when it is accepted. `today` is the day in
 * Rio Verde (`localDay`). `openMonths` are the open ones (`isMonthOpen`) among
 * `justificationPeriodMonths(from, to)`. An impossible date or a reversed period is reported alone.
 * The months of a period that is too long are not checked. Throws if `today` is not a date.
 */
export function justificationPeriodErrors(
  from: string,
  to: string,
  today: string,
  openMonths: readonly string[],
): JustificationPeriodError[] {
  if (!isCalendarDate(today)) throw new Error(`Invalid date, expected YYYY-MM-DD: ${today}`);
  if (!isCalendarDate(from) || !isCalendarDate(to)) return ['invalid_date'];
  if (to < from) return ['to_before_from'];
  const errors: JustificationPeriodError[] = [];
  if (isTooLong(from, to)) errors.push('period_too_long');
  if (daysBetween(today, to) > MAX_JUSTIFICATION_DAYS_AHEAD) errors.push('too_far_ahead');
  if (justificationPeriodMonths(from, to).some((month) => !openMonths.includes(month))) {
    errors.push('month_closed');
  }
  return errors;
}

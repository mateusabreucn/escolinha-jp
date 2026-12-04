import { startOfLocalDay } from '../dates/rio-verde-date.js';

/** A month closes at the end of this day of the next month, in Rio Verde (M6-D11). */
export const ATTENDANCE_CLOSE_DAY = 5;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** True for `YYYY-MM`. */
export function isValidMonth(month: string): boolean {
  return MONTH.test(month);
}

/** The month (`YYYY-MM`) of a calendar day (`YYYY-MM-DD`). */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/**
 * The instant a month (`YYYY-MM`) closes: the end of day 5 of the next month in Rio Verde, given as
 * the first closed instant (00:00:00.000 of day 6). The month is open while `now` is before it. To
 * show the last day marks are accepted, show day `ATTENDANCE_CLOSE_DAY`, not the day of this instant.
 * Throws for anything but `YYYY-MM`.
 */
export function monthCloseAt(month: string): Date {
  if (!isValidMonth(month)) throw new Error(`Invalid month, expected YYYY-MM: ${month}`);
  const [year, number] = month.split('-').map(Number) as [number, number];
  // `Date.UTC` months start at 0, so `number` is already the next month, December included.
  const firstClosedDay = new Date(Date.UTC(year, number, ATTENDANCE_CLOSE_DAY + 1));
  return startOfLocalDay(firstClosedDay.toISOString().slice(0, 10));
}

/** A reopening of a closed month (M6-D12). Dates may come from the database or from JSON. */
export interface MonthReopening {
  /** `YYYY-MM`, or the stored first day `YYYY-MM-01`. */
  month: string;
  closesAt: Date | string;
  /** Set once someone used "Fechar mês". */
  closedAt: Date | string | null;
}

/**
 * Whether attendance of a month (`YYYY-MM`) may be written at `now` (M6-D11, D12): until the month
 * closes, and afterwards only while a reopening of that month has not been closed and its
 * `closesAt` is still ahead.
 */
export function isMonthOpen(
  month: string,
  now: Date,
  activeReopening: MonthReopening | null,
): boolean {
  if (now < monthCloseAt(month)) return true;
  if (!activeReopening || monthOf(activeReopening.month) !== month) return false;
  return activeReopening.closedAt === null && new Date(activeReopening.closesAt) > now;
}

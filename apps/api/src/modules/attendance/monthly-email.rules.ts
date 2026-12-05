import { localDay, monthCloseAt, monthOf } from '@escolinha/shared';

/** The email goes out this long after the month closed: day 6 at 07:00 in Rio Verde (M6-D21). */
const SEND_AFTER_CLOSE_MS = 7 * 60 * 60 * 1000;

/** The month (`YYYY-MM`) before this one. */
function previousMonth(month: string): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  // `Date.UTC` months start at 0, so `number - 2` is the month before, January included.
  return new Date(Date.UTC(year, number - 2, 1)).toISOString().slice(0, 7);
}

/**
 * The month whose email is due at `now` (M6-D21, D22): the month before the current one in Rio
 * Verde, from day 6 at 07:00 on; null before that. Whether it was already sent is the ledger's
 * answer (`scheduled_runs`), not this one's.
 */
export function monthlyEmailPeriod(now: Date): string | null {
  const month = previousMonth(monthOf(localDay(now)));
  return now.getTime() >= monthCloseAt(month).getTime() + SEND_AFTER_CLOSE_MS ? month : null;
}

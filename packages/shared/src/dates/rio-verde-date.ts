/**
 * Calendar dates in Rio Verde (GO), whatever the time zone of the host. Everything goes through the
 * `America/Sao_Paulo` zone, so no offset is written by hand.
 */
const DAY_MS = 86_400_000;

const SAO_PAULO_DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The calendar day (`YYYY-MM-DD`) in Rio Verde at `now`: a late-evening action counts for its local day. */
export function localDay(now: Date): string {
  const parts = Object.fromEntries(
    SAO_PAULO_DAY.formatToParts(now).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** The year in Rio Verde at `now`: a submission on 31 December at 22:00 belongs to that year. */
export function localYear(now: Date): number {
  return Number(localDay(now).slice(0, 4));
}

/**
 * The first instant of a calendar day (`YYYY-MM-DD`, which must exist) in Rio Verde. It searches
 * for the moment `localDay` turns, which stays right when the zone's offset changes, even on a day
 * whose midnight was skipped by summer time.
 */
export function startOfLocalDay(day: string): Date {
  const utcMidnight = Date.parse(`${day}T00:00:00Z`);
  let before = utcMidnight - DAY_MS; // still an earlier day in Rio Verde
  let reached = utcMidnight + DAY_MS; // already `day` in Rio Verde
  while (reached - before > 1) {
    const middle = Math.floor((before + reached) / 2);
    if (localDay(new Date(middle)) < day) before = middle;
    else reached = middle;
  }
  return new Date(reached);
}

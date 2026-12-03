const SAO_PAULO_YEAR = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
});

/** The year in Rio Verde at `now`: a submission on 31 December at 22:00 belongs to that year. */
export function localYear(now: Date): number {
  return Number(SAO_PAULO_YEAR.format(now));
}

// en-CA formats a date as YYYY-MM-DD.
const SAO_PAULO_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The calendar day (`YYYY-MM-DD`) in Rio Verde at `now`: the approval day of M4-D10. */
export function localDay(now: Date): string {
  return SAO_PAULO_DAY.format(now);
}

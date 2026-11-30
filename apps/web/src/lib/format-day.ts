/** `2026-11-20` as `20/11/2026`. A calendar day has no time zone, so it is never run through `Date`. */
export function formatDay(day: string): string {
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}`;
}

/** Today's calendar day (`YYYY-MM-DD`) in Rio Verde, whatever the device's time zone. */
export function todayInBrazil(now: Date = new Date()): string {
  const part = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return `${part.year}-${part.month}-${part.day}`;
}

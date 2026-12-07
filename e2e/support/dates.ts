/** Today on the calendar of Rio Verde, which the API and the panel use, whatever this machine's. */
export function todayInRioVerde(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

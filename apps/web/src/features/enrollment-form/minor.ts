import { isMinorOn } from '@escolinha/shared';

const SAO_PAULO_DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today in Rio Verde as `YYYY-MM-DD`, the same day the shared schema counts for the submission. */
export function todayInSaoPaulo(now: Date = new Date()): string {
  const parts = Object.fromEntries(
    SAO_PAULO_DAY.formatToParts(now).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** True when the birth date typed so far makes the athlete a minor today (M4-D10). */
export function isMinorToday(birthDate: string | undefined, now: Date = new Date()): boolean {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return false;
  try {
    return isMinorOn(birthDate, todayInSaoPaulo(now));
  } catch {
    // A date that does not exist (2012-02-30): the field shows its own error.
    return false;
  }
}

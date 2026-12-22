import { formatDay, todayInBrazil } from '@/lib/format-day';

/** With fewer days left than this, the panel warns that the password is about to expire. */
export const PASSWORD_EXPIRY_NOTICE_DAYS = 15;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Calendar days, in Brasília time, from `now` to the day the password expires. */
export function daysUntilExpiry(expiresAt: string, now: Date = new Date()): number {
  const expiryDay = todayInBrazil(new Date(expiresAt));
  // Both are `YYYY-MM-DD`, read as UTC midnight, so the difference is a whole number of days.
  return (Date.parse(expiryDay) - Date.parse(todayInBrazil(now))) / DAY_MS;
}

export function isExpiringSoon(daysLeft: number): boolean {
  return daysLeft < PASSWORD_EXPIRY_NOTICE_DAYS;
}

/** The days left when the panel should warn; null otherwise, and when no date is known. */
export function daysToWarn(expiresAt: string | null | undefined, now?: Date): number | null {
  if (!expiresAt) return null;
  const days = daysUntilExpiry(expiresAt, now);
  return isExpiringSoon(days) ? days : null;
}

/** `dd/mm/aaaa` of the day the password expires, in Brasília time. */
export function formatExpiryDate(expiresAt: string): string {
  return formatDay(todayInBrazil(new Date(expiresAt)));
}

export function expiryMessage(daysLeft: number): string {
  if (daysLeft <= 0) return 'Sua senha vence hoje.';
  if (daysLeft === 1) return 'Sua senha vence amanhã.';
  return `Sua senha vence em ${daysLeft} dias.`;
}

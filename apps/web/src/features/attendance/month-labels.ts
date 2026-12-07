import { isValidMonth, localDay, monthOf } from '@escolinha/shared';

const MONTH_NAME = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const firstDay = (month: string) => new Date(`${month}-01T12:00:00.000Z`);

/** `2026-12` as "Dezembro de 2026". */
export function monthTitle(month: string): string {
  const name = MONTH_NAME.format(firstDay(month));
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** `2026-01` minus one month is `2025-12`. */
export function shiftMonth(month: string, months: number): string {
  const date = firstDay(month);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 7);
}

/** The current month in Rio Verde, whatever the device's time zone. */
export function currentMonth(now: Date = new Date()): string {
  return monthOf(localDay(now));
}

/** The month the address asks for, when it is one that has begun; otherwise the current one. */
export function monthFromAddress(asked: string | null, current: string): string {
  return asked !== null && isValidMonth(asked) && asked <= current ? asked : current;
}

/** `2026-12` as "dezembro de 2026", for the middle of a sentence. */
export function monthName(month: string): string {
  return MONTH_NAME.format(firstDay(month));
}

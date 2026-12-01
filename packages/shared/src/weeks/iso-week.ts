const ISO_WEEK = /^(\d{4})-W(\d{2})$/;
const DAY_MS = 86_400_000;

const RIO_VERDE_DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The calendar day in Rio Verde at `now`, as a UTC midnight, so date maths ignores the host zone. */
function rioVerdeDay(now: Date): Date {
  const parts = Object.fromEntries(
    RIO_VERDE_DAY.formatToParts(now).map((part) => [part.type, part.value]),
  );
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
}

/** Monday of ISO week 1: the week that holds 4 January. */
function firstMonday(year: number): Date {
  const january4 = new Date(Date.UTC(year, 0, 4));
  const weekday = (january4.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(january4.getTime() - weekday * DAY_MS);
}

function parseWeek(week: string): { start: Date; end: Date } | null {
  const match = ISO_WEEK.exec(week);
  if (!match) return null;
  const year = Number(match[1]);
  const number = Number(match[2]);
  if (number < 1 || number > 53) return null;
  const start = new Date(firstMonday(year).getTime() + (number - 1) * 7 * DAY_MS);
  // A week belongs to the year of its Thursday; week 53 only exists in some years.
  const thursday = new Date(start.getTime() + 3 * DAY_MS);
  if (thursday.getUTCFullYear() !== year) return null;
  return { start, end: new Date(start.getTime() + 6 * DAY_MS) };
}

/** True for `YYYY-Www` naming an ISO week that exists (2026-W53 does, 2027-W53 does not). */
export function isValidIsoWeek(week: string): boolean {
  return parseWeek(week) !== null;
}

/** Monday and Sunday (`YYYY-MM-DD`) of an ISO week. Throws for a week that does not exist. */
export function isoWeekRange(week: string): { start: string; end: string } {
  const range = parseWeek(week);
  if (!range) throw new Error(`Invalid ISO week, expected YYYY-Www: ${week}`);
  return { start: toIsoDate(range.start), end: toIsoDate(range.end) };
}

/** The ISO week (`YYYY-Www`) of the Rio Verde calendar day at `now`. */
export function currentIsoWeek(now: Date): string {
  const day = rioVerdeDay(now);
  const weekday = (day.getUTCDay() + 6) % 7; // Monday = 0
  const thursday = new Date(day.getTime() + (3 - weekday) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const dayOfYear = Math.round((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY_MS);
  const number = Math.floor(dayOfYear / 7) + 1;
  return `${year}-W${String(number).padStart(2, '0')}`;
}

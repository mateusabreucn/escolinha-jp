/**
 * Plain `YYYY-MM-DD` days and their `dd/mm/aaaa` text, for the date field. A calendar day has no
 * time zone, so an ISO string is never run through `new Date(value)` (that reads it as UTC and can
 * land on the previous day). A `Date` here is always built from year, month and day at local
 * midnight, and read back with the local getters.
 */

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const TEXT = /^(\d{2})\/(\d{2})\/(\d{4})$/;

/** Years before this are refused: a typed `01/03/0010` is a slip, not a birth date. */
const FIRST_YEAR = 1000;

function isRealDay(year: number, month: number, day: number): boolean {
  if (year < FIRST_YEAR) return false;
  const check = new Date(year, month - 1, day);
  return check.getFullYear() === year && check.getMonth() === month - 1 && check.getDate() === day;
}

/** The text of a field being typed: digits only, slashes added, at most `dd/mm/aaaa`. */
export function maskDateText(raw: string): string {
  const iso = ISO.exec(raw.trim());
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/** `01/03/2010` as `2010-03-01`; `null` for anything unfinished or that is not a real day. */
export function textToIso(text: string): string | null {
  const match = TEXT.exec(text);
  if (!match) return null;
  const [, day, month, year] = match;
  return isRealDay(Number(year), Number(month), Number(day)) ? `${year}-${month}-${day}` : null;
}

/** `2010-03-01` as `01/03/2010`; empty for anything that is not an ISO day. */
export function isoToText(iso: string): string {
  const match = ISO.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

/** An ISO day as a `Date` at local midnight. Call it only with a valid `YYYY-MM-DD`. */
export function toLocalDate(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

/** The local year, month and day of a `Date` as `YYYY-MM-DD`. */
export function fromLocalDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${month}-${day}`;
}

export function isIsoDay(value: string | undefined): value is string {
  return value !== undefined && ISO.test(value);
}

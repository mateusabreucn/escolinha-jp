/** The M7 `measurement` enum (DBML), already used by disciplines since M4. */
export const MEASUREMENTS = ['time', 'distance', 'height', 'points'] as const;
export type Measurement = (typeof MEASUREMENTS)[number];

/** What a training item may record: never `points` (M5-D7). */
export const RESULT_MEASUREMENTS = ['time', 'distance', 'height'] as const;
export type ResultMeasurement = (typeof RESULT_MEASUREMENTS)[number];

export type ParsedMark =
  { ok: true; text: string; value: number } | { ok: false; error: 'invalid_mark' };

const INVALID: ParsedMark = { ok: false, error: 'invalid_mark' };

// Seconds only: 12, 12"5, 12.5, 12,5, 12"50, 0"9, 75.3 (whole, or 1 to 3 decimals).
const TIME_SECONDS = /^(\d{1,3})(?:[".,](\d{1,3}))?$/;
// Minutes with an apostrophe: 1'05"3.
const TIME_APOSTROPHE = /^(\d{1,2})'(\d{2})"(\d{1,3})$/;
// Minutes with a colon: 1:05.3, 1:05,30, 17:45.
const TIME_COLON = /^(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/;
// Hours: 1:02:35, 1:02:35,45.
const TIME_HOURS = /^(\d{1,2}):(\d{2}):(\d{2})(?:[.,](\d{1,3}))?$/;
// The CBAt result sheet: m.ss.cc, always two dots (2.21.43).
const TIME_SHEET = /^(\d{1,2})\.(\d{2})\.(\d{2})$/;
// Whole points, 1 to 99999: 5432, 5.432, 5.432 pts.
const POINTS = /^(\d{1,5}|[1-9]\d?\.\d{3})(?: ?pts)?$/;
// Metres: 5 / 5,20 / 5.20 / 5,20m / 5,20 m (whole, or 1 to 3 decimals; a unit only after decimals).
const METRES = /^(?:(\d{1,3})|(\d{1,3})[.,](\d{1,3})(?: ?m)?)$/;
// iPhone smart punctuation: curly and prime marks stand for " and '.
const DOUBLE_QUOTES = /[“”″]/g;
const SINGLE_QUOTES = /[‘’′]/g;

/** Decimal digits to a whole number of thousandths (`5` becomes 500, `50` becomes 500). */
function thousandths(fraction: string): number {
  return Number(fraction.padEnd(3, '0'));
}

function clockValue(hours: number, minutes: string, seconds: string, fraction = ''): number | null {
  if (Number(seconds) > 59) return null;
  return (
    hours * 3_600_000 + Number(minutes) * 60_000 + Number(seconds) * 1000 + thousandths(fraction)
  );
}

function timeValue(text: string): number | null {
  const seconds = TIME_SECONDS.exec(text);
  if (seconds) {
    return Number(seconds[1]) * 1000 + thousandths(seconds[2] ?? '');
  }
  const minutes = TIME_APOSTROPHE.exec(text) ?? TIME_COLON.exec(text) ?? TIME_SHEET.exec(text);
  if (minutes) {
    const [, m = '', s = '', fraction] = minutes;
    return clockValue(0, m, s, fraction);
  }
  const hours = TIME_HOURS.exec(text);
  if (hours) {
    const [, h = '', m = '', s = '', fraction] = hours;
    return Number(m) > 59 ? null : clockValue(Number(h), m, s, fraction);
  }
  return null;
}

function pointsValue(text: string): number | null {
  const match = POINTS.exec(text);
  return match ? Number(match[1]?.replace('.', '')) : null;
}

function metresValue(text: string): number | null {
  const match = METRES.exec(text);
  if (!match) return null;
  if (match[1] !== undefined) return Number(match[1]) * 1000;
  return Number(match[2]) * 1000 + thousandths(match[3] ?? '');
}

/**
 * Reads a mark as people type it (M5-D7, M7-D16). `value` is milliseconds for time, millimetres
 * for distance and height, and the points themselves for `points`. `text` is the trimmed input,
 * kept as typed. Anything else and a zero mark are `invalid_mark`. Training items never record
 * points: that is `RESULT_MEASUREMENTS`, not this parser.
 */
export function parseMark(input: string, measurement: Measurement): ParsedMark {
  const text = input.trim();
  const typed = text.replace(DOUBLE_QUOTES, '"').replace(SINGLE_QUOTES, "'");
  let value: number | null;
  if (measurement === 'time') value = timeValue(typed);
  else if (measurement === 'points') value = pointsValue(typed);
  else value = metresValue(typed);
  if (value === null || value <= 0) return INVALID;
  return { ok: true, text, value };
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

/** Time rounds to the hundredth: `12"50`, `1:05,30`, `1:02:35`, `1:02:35,45`. */
function formatTime(value: number): string {
  const hundredths = Math.round(value / 10);
  const wholeSeconds = Math.floor(hundredths / 100);
  const fraction = twoDigits(hundredths % 100);
  if (wholeSeconds < 60) return `${wholeSeconds}"${fraction}`;
  const seconds = twoDigits(wholeSeconds % 60);
  const minutes = Math.floor(wholeSeconds / 60);
  if (minutes < 60) return `${minutes}:${seconds},${fraction}`;
  const clock = `${Math.floor(minutes / 60)}:${twoDigits(minutes % 60)}:${seconds}`;
  return fraction === '00' ? clock : `${clock},${fraction}`;
}

/**
 * The pt-BR display of a stored value: `12"50`, `1:05,30` (DEV-181), `1:02:35`, `5,20 m`,
 * `5.432 pts`. It rounds, so an edit form must start from the typed text, never from this.
 */
export function formatMark(value: number, measurement: Measurement): string {
  if (measurement === 'time') return formatTime(value);
  if (measurement === 'points') return `${value.toLocaleString('pt-BR')} pts`;
  const centimetres = Math.round(value / 10);
  return `${Math.floor(centimetres / 100)},${twoDigits(centimetres % 100)} m`;
}

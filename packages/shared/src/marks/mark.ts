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
// Minutes with a colon: 1:05.3, 1:05,30.
const TIME_COLON = /^(\d{1,2}):(\d{2})[.,](\d{1,3})$/;
// Metres: 5 / 5,20 / 5.20 / 5,20m / 5,20 m (whole, or 1 to 3 decimals; a unit only after decimals).
const METRES = /^(?:(\d{1,3})|(\d{1,3})[.,](\d{1,3})(?: ?m)?)$/;
// iPhone smart punctuation: curly and prime marks stand for " and '.
const DOUBLE_QUOTES = /[“”″]/g;
const SINGLE_QUOTES = /[‘’′]/g;

/** Decimal digits to a whole number of thousandths (`5` becomes 500, `50` becomes 500). */
function thousandths(fraction: string): number {
  return Number(fraction.padEnd(3, '0'));
}

function timeValue(text: string): number | null {
  const seconds = TIME_SECONDS.exec(text);
  if (seconds) {
    return Number(seconds[1]) * 1000 + thousandths(seconds[2] ?? '');
  }
  const apostrophe = TIME_APOSTROPHE.exec(text) ?? TIME_COLON.exec(text);
  if (apostrophe) {
    const secondsPart = Number(apostrophe[2]);
    if (secondsPart > 59) return null;
    return Number(apostrophe[1]) * 60_000 + secondsPart * 1000 + thousandths(apostrophe[3] ?? '');
  }
  return null;
}

function metresValue(text: string): number | null {
  const match = METRES.exec(text);
  if (!match) return null;
  if (match[1] !== undefined) return Number(match[1]) * 1000;
  return Number(match[2]) * 1000 + thousandths(match[3] ?? '');
}

/**
 * Reads a mark as people type it (M5-D7). `value` is milliseconds for time and millimetres for
 * distance and height. `text` is the trimmed input, kept as typed. Anything else, a zero mark and
 * `points` are `invalid_mark`.
 */
export function parseMark(input: string, measurement: Measurement): ParsedMark {
  const text = input.trim();
  const typed = text.replace(DOUBLE_QUOTES, '"').replace(SINGLE_QUOTES, "'");
  let value: number | null;
  if (measurement === 'time') value = timeValue(typed);
  else if (measurement === 'distance' || measurement === 'height') value = metresValue(typed);
  else value = null;
  if (value === null || value <= 0) return INVALID;
  return { ok: true, text, value };
}

/**
 * The pt-BR display of a stored value: `12"50`, `1:05,30`, `5,20 m`. Time rounds to the
 * hundredth; from 60 s on it reads minutes, then seconds with a comma (DEV-181).
 */
export function formatMark(value: number, measurement: Measurement): string {
  if (measurement === 'time') {
    const hundredths = Math.round(value / 10);
    const wholeSeconds = Math.floor(hundredths / 100);
    const fraction = String(hundredths % 100).padStart(2, '0');
    if (wholeSeconds < 60) return `${wholeSeconds}"${fraction}`;
    const minutes = Math.floor(wholeSeconds / 60);
    return `${minutes}:${String(wholeSeconds % 60).padStart(2, '0')},${fraction}`;
  }
  if (measurement === 'distance' || measurement === 'height') {
    const centimetres = Math.round(value / 10);
    return `${Math.floor(centimetres / 100)},${String(centimetres % 100).padStart(2, '0')} m`;
  }
  return String(value);
}

export type ParsedWind = { ok: true; value: number } | { ok: false; error: 'invalid_wind' };

// A sign, one digit and at most one decimal, so the range is -9,9 to +9,9; the unit is optional.
// U+2212 is the typographic minus.
const WIND = /^([+\-−])?(\d)(?:[.,](\d))?(?: ?m\/s)?$/;

/** Reads a wind reading (M7-D16): `+1,8`, `-0.4`, `0`. `value` is metres per second. */
export function parseWind(input: string): ParsedWind {
  const match = WIND.exec(input.trim());
  if (!match) return { ok: false, error: 'invalid_wind' };
  const [, sign, whole, tenth = '0'] = match;
  const tenths = Number(`${whole}${tenth}`);
  const negative = sign !== undefined && sign !== '+' && tenths !== 0;
  return { ok: true, value: (negative ? -tenths : tenths) / 10 };
}

/** The pt-BR display of a wind reading: `+1,8 m/s`, `-0,4 m/s`, `0,0 m/s`. */
export function formatWind(value: number): string {
  const tenths = Math.round(value * 10);
  const sign = tenths > 0 ? '+' : tenths < 0 ? '-' : '';
  const absolute = Math.abs(tenths);
  return `${sign}${Math.floor(absolute / 10)},${absolute % 10} m/s`;
}

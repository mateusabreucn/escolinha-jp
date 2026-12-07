import { describe, expect, it } from 'vitest';
import { trainingContentSchema } from '../trainings/content.js';
import { formatMark, parseMark, RESULT_MEASUREMENTS } from './mark.js';

describe('parseMark: time', () => {
  it.each([
    ['12"5', '12"5', 12500],
    ['12.5', '12.5', 12500],
    ['12,5', '12,5', 12500],
    ['12"50', '12"50', 12500],
    ['0"9', '0"9', 900],
    ['59"99', '59"99', 59990],
    ['75.3', '75.3', 75300],
    ['12,125', '12,125', 12125],
    ['1\'05"3', '1\'05"3', 65300],
    ['1:05.3', '1:05.3', 65300],
    ['1:05,30', '1:05,30', 65300],
    ['1:59.99', '1:59.99', 119990],
    ['  12,5  ', '12,5', 12500],
    ['12', '12', 12000],
    ['100', '100', 100000],
  ])('accepts %s', (input, text, value) => {
    expect(parseMark(input, 'time')).toEqual({ ok: true, text, value });
  });

  it.each([
    '',
    '   ',
    '1234',
    '12"',
    '"5',
    'abc',
    '12s',
    '12,5s',
    '-12,5',
    '-1:05.3',
    '+12,5',
    '12..5',
    '12,5,5',
    '12 5',
    '1:5.3',
    '1:60.0',
    "1'05.3",
    '1:05"3',
    '0',
    '0,0',
    '0"0',
    '12,5555',
    '1:05.',
    '5,20m',
    '1e3',
  ])('rejects %j', (input) => {
    expect(parseMark(input, 'time')).toEqual({ ok: false, error: 'invalid_mark' });
  });
});

describe('parseMark: long time forms (M7-D16)', () => {
  it.each([
    ['17:45', 1_065_000],
    ['1:00', 60_000],
    ['99:59', 5_999_000],
    ['1:02:35', 3_755_000],
    ['1:02:35,45', 3_755_450],
    ['1:02:35.4', 3_755_400],
    ['12:00:00', 43_200_000],
    ['2.21.43', 141_430],
    ['0.59.99', 59_990],
    ['12.05.00', 725_000],
  ])('accepts %s', (input, value) => {
    expect(parseMark(input, 'time')).toEqual({ ok: true, text: input, value });
  });

  it.each([
    '1:5',
    '1:60',
    '1:60:00',
    '1:00:60',
    '1:2:35',
    '1:02:3',
    '100:00:00',
    '1:02:35,',
    '0:00',
    '0:00:00',
    '0.00.00',
    '2.60.00',
    '2.21.4',
    '2.1.43',
    '2.21,43',
    '2,21.43',
    '1.02.21.43',
    '1:02.35.1',
  ])('rejects %j', (input) => {
    expect(parseMark(input, 'time')).toEqual({ ok: false, error: 'invalid_mark' });
  });

  it.each([
    ['12.5', 12_500],
    ['1.000', 1_000],
    ['17.45', 17_450],
  ])('still reads %s as seconds', (input, value) => {
    expect(parseMark(input, 'time')).toMatchObject({ ok: true, value });
  });

  it.each(['17:45', '1:02:35', '2.21.43', '5.432 pts'])(
    'keeps %s out of distance and height',
    (input) => {
      expect(parseMark(input, 'distance').ok).toBe(false);
      expect(parseMark(input, 'height').ok).toBe(false);
    },
  );
});

describe.each(['distance', 'height'] as const)('parseMark: %s', (measurement) => {
  it.each([
    ['5,20', '5,20', 5200],
    ['5.20', '5.20', 5200],
    ['5,20m', '5,20m', 5200],
    ['5,20 m', '5,20 m', 5200],
    ['1,8', '1,8', 1800],
    ['0,95', '0,95', 950],
    ['12,345', '12,345', 12345],
    ['5', '5', 5000],
    ['120', '120', 120000],
  ])('accepts %s', (input, text, value) => {
    expect(parseMark(input, measurement)).toEqual({ ok: true, text, value });
  });

  it.each([
    '',
    '5m',
    '1234',
    '-5,20',
    'cinco',
    '5,20km',
    '5,,20',
    '5:20',
    '5"20',
    '0,00',
    '5,2000',
    ',5',
    '5,',
  ])('rejects %j', (input) => {
    expect(parseMark(input, measurement)).toEqual({ ok: false, error: 'invalid_mark' });
  });
});

describe('parseMark: smart punctuation', () => {
  it.each([
    ['12”5', '12"5', 'time'],
    ['12“5', '12"5', 'time'],
    ['12″5', '12"5', 'time'],
    ['1’05”3', '1\'05"3', 'time'],
    ['1‘05″3', '1\'05"3', 'time'],
    ['1′05″3', '1\'05"3', 'time'],
  ] as const)('reads %s like %s', (typed, plain, measurement) => {
    const expected = parseMark(plain, measurement);
    expect(expected.ok).toBe(true);
    const parsed = parseMark(typed, measurement);
    expect(parsed).toMatchObject({ ok: true, text: typed });
    if (parsed.ok && expected.ok) expect(parsed.value).toBe(expected.value);
  });
});

describe('parseMark: points (M7-D16)', () => {
  it.each([
    ['1', 1],
    ['10', 10],
    ['5432', 5432],
    ['5.432', 5432],
    ['5.432 pts', 5432],
    ['5432pts', 5432],
    ['99999', 99_999],
    ['99.999 pts', 99_999],
  ])('accepts %s as %i points', (input, value) => {
    expect(parseMark(input, 'points')).toEqual({ ok: true, text: input, value });
  });

  it.each([
    '',
    'abc',
    '0',
    '100000',
    '100.000',
    '10,5',
    '5,432',
    '5.43',
    '0.500',
    '-10',
    '12"5',
    '5,20 m',
    'pts',
  ])('rejects %j', (input) => {
    expect(parseMark(input, 'points')).toEqual({ ok: false, error: 'invalid_mark' });
  });
});

describe('training items still refuse points (M5-D7)', () => {
  const content = (resultMeasurement: string) => ({
    mode: 'prescribed',
    blocks: [
      {
        kind: 'main',
        position: 1,
        items: [{ position: 1, exercise: 'Tiros', recordsResult: true, resultMeasurement }],
      },
    ],
  });

  it('does not list points among what an item records', () => {
    expect(RESULT_MEASUREMENTS).toEqual(['time', 'distance', 'height']);
  });

  it('refuses an item that records points', () => {
    expect(trainingContentSchema.safeParse(content('time')).success).toBe(true);
    expect(trainingContentSchema.safeParse(content('points')).success).toBe(false);
  });
});

describe('formatMark', () => {
  it.each([
    [12500, 'time', '12"50'],
    [900, 'time', '0"90'],
    [59990, 'time', '59"99'],
    // 60 s or more: minutes, then the seconds with a comma (DEV-181), as people write it here.
    [65300, 'time', '1:05,30'],
    [60000, 'time', '1:00,00'],
    [59995, 'time', '1:00,00'],
    [605010, 'time', '10:05,01'],
    [5200, 'distance', '5,20 m'],
    [1800, 'height', '1,80 m'],
    [950, 'distance', '0,95 m'],
    // Under an hour keeps the M5 form; from an hour on it reads h:mm:ss (M7-D16).
    [1_065_000, 'time', '17:45,00'],
    [3_599_990, 'time', '59:59,99'],
    [3_599_995, 'time', '1:00:00'],
    [3_755_000, 'time', '1:02:35'],
    [3_755_450, 'time', '1:02:35,45'],
    [43_200_050, 'time', '12:00:00,05'],
    [1, 'points', '1 pts'],
    [999, 'points', '999 pts'],
    [5432, 'points', '5.432 pts'],
    [99_999, 'points', '99.999 pts'],
  ] as const)('formats %i %s as %s', (value, measurement, expected) => {
    expect(formatMark(value, measurement)).toBe(expected);
  });

  it('round-trips what it prints', () => {
    for (const value of [900, 12500, 59990, 65300, 119990, 1_065_000, 3_755_000, 3_755_450]) {
      expect(parseMark(formatMark(value, 'time'), 'time')).toMatchObject({ ok: true, value });
    }
    expect(parseMark(formatMark(5200, 'distance'), 'distance')).toMatchObject({
      ok: true,
      value: 5200,
    });
    for (const value of [1, 999, 1000, 5432, 99_999]) {
      expect(parseMark(formatMark(value, 'points'), 'points')).toMatchObject({ ok: true, value });
    }
  });
});

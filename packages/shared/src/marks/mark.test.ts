import { describe, expect, it } from 'vitest';
import { formatMark, parseMark } from './mark.js';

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
  ])('accepts %s', (input, text, value) => {
    expect(parseMark(input, 'time')).toEqual({ ok: true, text, value });
  });

  it.each([
    '',
    '   ',
    '1:00',
    '12',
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

describe.each(['distance', 'height'] as const)('parseMark: %s', (measurement) => {
  it.each([
    ['5,20', '5,20', 5200],
    ['5.20', '5.20', 5200],
    ['5,20m', '5,20m', 5200],
    ['5,20 m', '5,20 m', 5200],
    ['1,8', '1,8', 1800],
    ['0,95', '0,95', 950],
    ['12,345', '12,345', 12345],
  ])('accepts %s', (input, text, value) => {
    expect(parseMark(input, measurement)).toEqual({ ok: true, text, value });
  });

  it.each([
    '',
    '5',
    '5m',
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

describe('parseMark: points', () => {
  it.each(['10', '10,5', '', 'abc'])('rejects %j', (input) => {
    expect(parseMark(input, 'points')).toEqual({ ok: false, error: 'invalid_mark' });
  });
});

describe('formatMark', () => {
  it.each([
    [12500, 'time', '12"50'],
    [900, 'time', '0"90'],
    [59990, 'time', '59"99'],
    [65300, 'time', '1:05.30'],
    [60000, 'time', '1:00.00'],
    [5200, 'distance', '5,20 m'],
    [1800, 'height', '1,80 m'],
    [950, 'distance', '0,95 m'],
  ] as const)('formats %i %s as %s', (value, measurement, expected) => {
    expect(formatMark(value, measurement)).toBe(expected);
  });

  it('round-trips what it prints', () => {
    for (const value of [900, 12500, 59990, 65300, 119990]) {
      expect(parseMark(formatMark(value, 'time'), 'time')).toMatchObject({ ok: true, value });
    }
    expect(parseMark(formatMark(5200, 'distance'), 'distance')).toMatchObject({
      ok: true,
      value: 5200,
    });
  });
});

import { describe, expect, it } from 'vitest';
import { formatWind, parseWind } from './wind.js';

describe('parseWind (M7-D16)', () => {
  it.each([
    ['+1,8', 1.8],
    ['-0.4', -0.4],
    ['0', 0],
    ['-0', 0],
    ['1,8', 1.8],
    ['+9,9', 9.9],
    ['-9,9', -9.9],
    ['−2,1', -2.1],
    ['  +2,0  ', 2],
    ['+1,8 m/s', 1.8],
    ['-0,4m/s', -0.4],
  ])('reads %j as %d m/s', (input, value) => {
    expect(parseWind(input)).toEqual({ ok: true, value });
  });

  it.each(['', '+10', '10,0', '-10', '1,85', '+', '1,', ',8', '++1', 'abc', '1 8', '1,8 km/h'])(
    'rejects %j',
    (input) => {
      expect(parseWind(input)).toEqual({ ok: false, error: 'invalid_wind' });
    },
  );
});

describe('formatWind', () => {
  it.each([
    [1.8, '+1,8 m/s'],
    [-0.4, '-0,4 m/s'],
    [0, '0,0 m/s'],
    [-0, '0,0 m/s'],
    [2, '+2,0 m/s'],
    [-9.9, '-9,9 m/s'],
  ])('prints %d as %s', (value, text) => {
    expect(formatWind(value)).toBe(text);
  });

  it('round-trips every value it can store', () => {
    for (let tenths = -99; tenths <= 99; tenths += 1) {
      const value = tenths / 10;
      expect(parseWind(formatWind(value))).toEqual({ ok: true, value });
    }
  });
});

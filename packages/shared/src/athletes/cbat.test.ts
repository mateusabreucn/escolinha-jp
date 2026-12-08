import { describe, expect, it } from 'vitest';
import { parseSusCardNumber } from './cbat.js';

describe('parseSusCardNumber (M7-D30)', () => {
  it.each([
    ['706003555000002', '706003555000002'],
    ['706 0035 5500 0002', '706003555000002'],
    [' 706.0035.5500-0002 ', '706003555000002'],
  ])('reads %j as %s', (input, digits) => {
    expect(parseSusCardNumber(input)).toBe(digits);
  });

  it.each(['', '70600355500000', '7060035550000023', '70600355500000a', '706003555/000002'])(
    'refuses %j',
    (input) => {
      expect(parseSusCardNumber(input)).toBeNull();
    },
  );
});

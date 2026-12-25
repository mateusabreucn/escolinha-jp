import { describe, expect, it } from 'vitest';
import { formatDayMonth } from './format';

describe('formatDayMonth', () => {
  it.each([
    ['2027-04-05', '5 de abril'],
    ['2027-09-28', '28 de setembro'],
    ['2027-05-01', '1º de maio'],
  ])('%s reads %s', (day, text) => {
    expect(formatDayMonth(day)).toBe(text);
  });
});

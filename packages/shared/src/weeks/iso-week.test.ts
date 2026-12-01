import { describe, expect, it } from 'vitest';
import { currentIsoWeek, isValidIsoWeek, isoWeekRange } from './iso-week.js';

describe('isoWeekRange', () => {
  it.each([
    ['2026-W49', '2026-11-30', '2026-12-06'],
    ['2026-W01', '2025-12-29', '2026-01-04'],
    ['2026-W53', '2026-12-28', '2027-01-03'],
    ['2027-W01', '2027-01-04', '2027-01-10'],
    ['2025-W01', '2024-12-30', '2025-01-05'],
    ['2024-W09', '2024-02-26', '2024-03-03'],
    ['2020-W53', '2020-12-28', '2021-01-03'],
  ])('%s runs %s to %s', (week, start, end) => {
    expect(isoWeekRange(week)).toEqual({ start, end });
  });

  it.each([
    '2027-W53',
    '2026-W54',
    '2026-W00',
    '2026-W1',
    '2026W49',
    '2026-w49',
    '26-W49',
    '',
    '2026-W49 ',
    'abc',
    '2026-W49-1',
  ])('rejects %j', (week) => {
    expect(() => isoWeekRange(week)).toThrow();
    expect(isValidIsoWeek(week)).toBe(false);
  });

  it('accepts the weeks that exist', () => {
    expect(isValidIsoWeek('2026-W53')).toBe(true);
    expect(isValidIsoWeek('2027-W01')).toBe(true);
  });
});

describe('currentIsoWeek', () => {
  it.each([
    // Rio Verde is UTC-3 all year.
    ['2026-12-01T12:00:00Z', '2026-W49'],
    ['2026-12-06T23:59:59-03:00', '2026-W49'],
    ['2026-12-07T00:00:00-03:00', '2026-W50'],
    // Sunday 21:30 in Rio Verde is already Monday in UTC: still the old week.
    ['2026-12-07T00:30:00Z', '2026-W49'],
    // Monday 00:00 in Rio Verde is 03:00 UTC.
    ['2026-12-07T03:00:00Z', '2026-W50'],
    ['2026-12-31T12:00:00Z', '2026-W53'],
    ['2027-01-03T23:59:59-03:00', '2026-W53'],
    ['2027-01-04T00:00:00-03:00', '2027-W01'],
    ['2027-01-04T02:59:59Z', '2026-W53'],
    ['2025-12-29T12:00:00Z', '2026-W01'],
    ['2026-01-01T12:00:00Z', '2026-W01'],
  ])('%s is in %s', (instant, week) => {
    expect(currentIsoWeek(new Date(instant))).toBe(week);
  });

  it('always gives a week that isoWeekRange accepts', () => {
    expect(isValidIsoWeek(currentIsoWeek(new Date('2026-06-15T10:00:00Z')))).toBe(true);
  });
});

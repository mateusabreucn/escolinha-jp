import { describe, expect, it } from 'vitest';
import { localDay, localYear, startOfLocalDay } from './rio-verde-date.js';

// Rio Verde (GO) keeps UTC-03:00 since 2019; before that it observed daylight saving time.

describe('localDay and localYear', () => {
  it.each([
    ['2026-11-26T02:59:59.999Z', '2026-11-25', 2026],
    ['2026-11-26T03:00:00.000Z', '2026-11-26', 2026],
    ['2027-01-01T02:59:59.999Z', '2026-12-31', 2026],
    ['2027-01-01T03:00:00.000Z', '2027-01-01', 2027],
  ])('reads %s as the Rio Verde day %s', (instant, day, year) => {
    expect(localDay(new Date(instant))).toBe(day);
    expect(localYear(new Date(instant))).toBe(year);
  });
});

describe('startOfLocalDay', () => {
  it.each([
    ['2026-12-06', '2026-12-06T03:00:00.000Z'],
    ['2027-01-01', '2027-01-01T03:00:00.000Z'],
    // Summer time was in force until 18 February 2018: midnight was at 02:00 UTC.
    ['2018-02-06', '2018-02-06T02:00:00.000Z'],
    // Summer time started at midnight on 4 November 2018, so that day began at 01:00 local.
    ['2018-11-04', '2018-11-04T03:00:00.000Z'],
  ])('finds the first instant of %s in Rio Verde', (day, instant) => {
    expect(startOfLocalDay(day).toISOString()).toBe(instant);
  });
});

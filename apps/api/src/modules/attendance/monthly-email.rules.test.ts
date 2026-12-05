import { describe, expect, it } from 'vitest';
import { monthlyEmailPeriod } from './monthly-email.rules.js';

// When the monthly email is due (M6-D21, D22): from day 6 at 07:00 in Rio Verde (UTC-03:00), for
// the month before the current one there.

describe('monthlyEmailPeriod', () => {
  it.each<[string, string, string | null]>([
    ['on day 1 at local midnight', '2026-12-01T03:00:00.000Z', null],
    ['at 23:59:59.999 of day 5', '2026-12-06T02:59:59.999Z', null],
    ['at 00:00 of day 6, when the month has just closed', '2026-12-06T03:00:00.000Z', null],
    ['at 06:59:59.999 of day 6', '2026-12-06T09:59:59.999Z', null],
    ['at 07:00 of day 6', '2026-12-06T10:00:00.000Z', '2026-11'],
    ['later on day 6', '2026-12-06T20:00:00.000Z', '2026-11'],
    ['on day 7 before 07:00', '2026-12-07T04:00:00.000Z', '2026-11'],
    ['on day 9', '2026-12-09T12:00:00.000Z', '2026-11'],
    // 2027-01-01T02:59Z is still 31 December in Rio Verde.
    ['on 31 December at 23:59 local, already January in UTC', '2027-01-01T02:59:00Z', '2026-11'],
    ['on 1 January local', '2027-01-01T03:00:00Z', null],
    ['on 6 January at 07:00, for December of the year before', '2027-01-06T10:00:00Z', '2026-12'],
    // 1 December 01:00 UTC is 30 November 22:00 in Rio Verde.
    ['on 30 November local, already December in UTC', '2026-12-01T01:00:00Z', '2026-10'],
    ['in March, for February', '2027-03-06T10:00:00Z', '2027-02'],
  ])('%s (%s) is %s', (_name, now, period) => {
    expect(monthlyEmailPeriod(new Date(now))).toBe(period);
  });
});

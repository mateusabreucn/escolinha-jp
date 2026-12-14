import { describe, expect, it } from 'vitest';
import { moveRaceDateByYears, siteRaceStatus } from './race-status.js';

const link = 'https://example.org/inscricao';

describe('siteRaceStatus (M9-D2): the Rio Verde day decides', () => {
  // `now` is a UTC instant; Rio Verde is UTC-3 all year.
  it.each([
    // [name, raceDate, registrationUrl, now, status]
    ['future date with a link', '2027-04-05', link, '2027-03-01T12:00:00Z', 'open'],
    ['future date without a link', '2027-04-05', null, '2027-03-01T12:00:00Z', 'soon'],
    ['past date with a link', '2027-04-05', link, '2027-04-06T12:00:00Z', 'closed'],
    ['past date without a link', '2027-04-05', null, '2027-04-06T12:00:00Z', 'closed'],
    ['race day, morning, with a link', '2027-04-05', link, '2027-04-05T11:00:00Z', 'open'],
    ['race day, morning, without a link', '2027-04-05', null, '2027-04-05T11:00:00Z', 'soon'],
    // 2027-04-06T01:30Z is still 22:30 on the 5th in Rio Verde: not closed yet.
    [
      '22:30 on race day (already the next day in UTC)',
      '2027-04-05',
      link,
      '2027-04-06T01:30:00Z',
      'open',
    ],
    // 2027-04-06T03:00Z is 00:00 on the 6th in Rio Verde: closed.
    ['midnight after race day', '2027-04-05', link, '2027-04-06T03:00:00Z', 'closed'],
    // 2027-04-04T23:00-03:00 is 02:00Z on the 5th in UTC; the Rio Verde day is still the 4th.
    [
      'the day before, late evening (already race day in UTC)',
      '2027-04-05',
      null,
      '2027-04-05T02:00:00Z',
      'soon',
    ],
    ['an empty link counts as no link', '2027-04-05', '', '2027-03-01T12:00:00Z', 'soon'],
  ])('%s', (_name, raceDate, registrationUrl, now, expected) => {
    expect(siteRaceStatus({ raceDate, registrationUrl }, new Date(now))).toBe(expected);
  });
});

describe('moveRaceDateByYears (copy of a circuit year)', () => {
  it.each([
    ['2026-04-05', 1, '2027-04-05'],
    ['2026-04-05', 3, '2029-04-05'],
    ['2026-04-05', -1, '2025-04-05'],
    ['2026-12-31', 1, '2027-12-31'],
    ['2028-02-29', 1, '2029-02-28'],
    ['2028-02-29', 4, '2032-02-29'],
    ['2028-02-29', -4, '2024-02-29'],
    ['2027-02-28', 1, '2028-02-28'],
  ])('%s moved by %i year(s) is %s', (day, years, expected) => {
    expect(moveRaceDateByYears(day, years)).toBe(expected);
  });
});

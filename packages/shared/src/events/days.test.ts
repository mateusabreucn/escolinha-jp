import { describe, expect, it } from 'vitest';
import {
  MAX_EVENT_DAYS,
  eventDays,
  eventFirstDay,
  eventLastDay,
  eventLastDayEnded,
  eventStarted,
  eventTooLong,
} from './days.js';

describe('event days in Rio Verde (M7-D2)', () => {
  it('keeps an event at 22:00 local on its local day, not on the UTC one', () => {
    // 10 March 22:00 to 23:00 in Rio Verde is already 11 March in UTC.
    const event = { startsAt: '2027-03-11T01:00:00Z', endsAt: '2027-03-11T02:00:00Z' };
    expect(eventFirstDay(event)).toBe('2027-03-10');
    expect(eventLastDay(event)).toBe('2027-03-10');
    expect(eventDays(event)).toEqual(['2027-03-10']);
  });

  it('lists every day of a multi-day event, across a month and a leap day', () => {
    const event = { startsAt: '2028-02-28T08:00:00-03:00', endsAt: '2028-03-01T18:00:00-03:00' };
    expect(eventDays(event)).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
  });

  // An end at exactly 00:00 in Rio Verde is the end of the day before (DEV-218 review): a party
  // from 20:00 to 00:00 is one day, one roll call, and its checkbox closes at that midnight.
  it.each([
    ['20:00 to 00:00', '2027-03-10T20:00:00-03:00', '2027-03-11T00:00:00-03:00', ['2027-03-10']],
    [
      '20:00 to 00:01',
      '2027-03-10T20:00:00-03:00',
      '2027-03-11T00:01:00-03:00',
      ['2027-03-10', '2027-03-11'],
    ],
    [
      '20:00 to 23:59:59.999',
      '2027-03-10T20:00:00-03:00',
      '2027-03-10T23:59:59.999-03:00',
      ['2027-03-10'],
    ],
    [
      '00:00 to 00:00 the next day',
      '2027-03-10T00:00:00-03:00',
      '2027-03-11T00:00:00-03:00',
      ['2027-03-10'],
    ],
    ['00:00 to 08:00', '2027-03-10T00:00:00-03:00', '2027-03-10T08:00:00-03:00', ['2027-03-10']],
    [
      '23:00 to 00:00 two days later',
      '2027-03-10T23:00:00-03:00',
      '2027-03-12T00:00:00-03:00',
      ['2027-03-10', '2027-03-11'],
    ],
    // 03:00 UTC is 00:00 in Rio Verde: the UTC date must not decide.
    ['given in UTC', '2027-03-10T23:00:00Z', '2027-03-11T03:00:00Z', ['2027-03-10']],
  ])('an event from %s', (_name, startsAt, endsAt, days) => {
    const event = { startsAt, endsAt };
    expect(eventDays(event)).toEqual(days);
    expect(eventLastDay(event)).toBe(days.at(-1));
  });

  it('closes the last day at the midnight an event ends on', () => {
    const party = { endsAt: '2027-03-11T00:00:00-03:00' };
    expect(eventLastDayEnded(party, new Date('2027-03-10T23:59:59.999-03:00'))).toBe(false);
    expect(eventLastDayEnded(party, new Date('2027-03-11T00:00:00-03:00'))).toBe(true);
  });

  it('accepts Date values as well as ISO strings', () => {
    const event = {
      startsAt: new Date('2027-03-10T11:00:00Z'),
      endsAt: new Date('2027-03-10T13:00:00Z'),
    };
    expect(eventDays(event)).toEqual(['2027-03-10']);
  });

  it.each([
    ['14 days', '2027-03-14T23:59:59-03:00', 14, false],
    ['14 days, ending at 00:00 of the 15th', '2027-03-15T00:00:00-03:00', 14, false],
    ['15 days', '2027-03-15T00:00:01-03:00', 15, true],
  ])('limits an event to 14 calendar days: %s', (_name, endsAt, count, tooLong) => {
    const event = { startsAt: '2027-03-01T00:00:00-03:00', endsAt };
    expect(MAX_EVENT_DAYS).toBe(14);
    expect(eventDays(event)).toHaveLength(count);
    expect(eventTooLong(event)).toBe(tooLong);
  });

  it('counts calendar days, not 24-hour periods', () => {
    // A little over 13 days of elapsed time, on 15 different dates.
    const event = { startsAt: '2027-03-01T23:00:00-03:00', endsAt: '2027-03-15T01:00:00-03:00' };
    expect(eventTooLong(event)).toBe(true);
  });
});

describe('event moments', () => {
  const startsAt = '2027-03-10T08:00:00-03:00';

  it.each([
    ['2027-03-10T07:59:59.999-03:00', false],
    ['2027-03-10T08:00:00-03:00', true],
    ['2027-03-10T08:00:00.001-03:00', true],
  ])('at %s the event has started: %s', (now, started) => {
    expect(eventStarted({ startsAt }, new Date(now))).toBe(started);
  });

  it.each([
    ['2027-03-12T23:59:59.999-03:00', false],
    ['2027-03-13T00:00:00-03:00', true],
  ])('at %s the last day has ended: %s', (now, ended) => {
    expect(eventLastDayEnded({ endsAt: '2027-03-12T12:00:00-03:00' }, new Date(now))).toBe(ended);
  });
});

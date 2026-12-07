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

  it('counts the day an event ends on, even at 00:00', () => {
    const event = { startsAt: '2027-03-10T20:00:00-03:00', endsAt: '2027-03-11T00:00:00-03:00' };
    expect(eventDays(event)).toEqual(['2027-03-10', '2027-03-11']);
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
    ['15 days', '2027-03-15T00:00:00-03:00', 15, true],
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

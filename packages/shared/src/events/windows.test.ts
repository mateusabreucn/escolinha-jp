import { describe, expect, it } from 'vitest';
import { attendanceToggleOpen, joinProblem, rsvpProblem, resultsOpen } from './windows.js';

const event = {
  access: 'open' as const,
  startsAt: '2027-03-10T08:00:00-03:00',
  cancelledAt: null,
};
const before = new Date('2027-03-10T07:59:59.999-03:00');
const atStart = new Date('2027-03-10T08:00:00-03:00');
const later = new Date('2027-04-10T08:00:00-03:00');

describe('rsvpProblem (M7-D7)', () => {
  it.each([
    ['the family before the start', 'family', before, null],
    ['the family at the start instant', 'family', atStart, 'event_started'],
    ['the family afterwards', 'family', later, 'event_started'],
    ['staff at the start instant', 'staff', atStart, null],
    ['staff long afterwards', 'staff', later, null],
  ] as const)('answers for %s', (_name, by, now, problem) => {
    expect(rsvpProblem(event, by, now)).toBe(problem);
  });

  it.each(['family', 'staff'] as const)('refuses %s on a cancelled event', (by) => {
    const cancelled = { ...event, cancelledAt: '2027-03-01T12:00:00Z' };
    expect(rsvpProblem(cancelled, by, before)).toBe('event_cancelled');
    expect(rsvpProblem(cancelled, by, later)).toBe('event_cancelled');
  });
});

describe('joinProblem (M7-D5)', () => {
  it.each([
    ['active', before, null],
    ['on_leave', before, null],
    ['inactive', before, 'athlete_inactive'],
    ['active', atStart, 'event_started'],
    ['active', later, 'event_started'],
  ] as const)('answers for an %s athlete at %s', (status, now, problem) => {
    expect(joinProblem(event, status, now)).toBe(problem);
  });

  it('refuses a cancelled event', () => {
    const cancelled = { ...event, cancelledAt: new Date('2027-03-01T12:00:00Z') };
    expect(joinProblem(cancelled, 'active', before)).toBe('event_cancelled');
  });

  it('never lets anyone join an exclusive event', () => {
    expect(joinProblem({ ...event, access: 'exclusive' }, 'active', before)).toBe('event_not_open');
  });
});

describe('attendanceToggleOpen (M7-D32)', () => {
  const multiDay = { endsAt: '2027-03-12T10:00:00-03:00' };

  it.each([
    ['long before', '2027-01-01T00:00:00Z', true],
    ['after the end time, same day', '2027-03-12T18:00:00-03:00', true],
    ['at 23:59:59 of the last day', '2027-03-12T23:59:59-03:00', true],
    ['at 00:00 of the next day', '2027-03-13T00:00:00-03:00', false],
    ['afterwards', '2027-03-20T12:00:00-03:00', false],
  ])('%s', (_name, now, open) => {
    expect(attendanceToggleOpen(multiDay, new Date(now))).toBe(open);
  });

  it('closes at the midnight an event ends on (DEV-218 review)', () => {
    const party = { endsAt: '2027-03-13T00:00:00-03:00' };
    expect(attendanceToggleOpen(party, new Date('2027-03-12T23:59:59-03:00'))).toBe(true);
    expect(attendanceToggleOpen(party, new Date('2027-03-13T00:00:00-03:00'))).toBe(false);
  });

  it('uses the Rio Verde day of an event that ends at 22:00 local', () => {
    const night = { endsAt: '2027-03-13T01:00:00Z' };
    expect(attendanceToggleOpen(night, new Date('2027-03-12T23:59:59-03:00'))).toBe(true);
    expect(attendanceToggleOpen(night, new Date('2027-03-13T00:00:00-03:00'))).toBe(false);
  });
});

describe('resultsOpen (M7-D17)', () => {
  const event = { startsAt: '2026-12-12T21:00:00Z' };
  it.each([
    ['the day before at 23:59 in Rio Verde', '2026-12-12T02:59:59Z', false],
    ['the start day at 00:00, before the start instant', '2026-12-12T03:00:00Z', true],
    ['after the event', '2026-12-20T12:00:00Z', true],
  ])('%s', (_name, now, open) => {
    expect(resultsOpen(event, new Date(now))).toBe(open);
  });
});

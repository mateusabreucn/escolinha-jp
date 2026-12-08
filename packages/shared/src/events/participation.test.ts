import { describe, expect, it } from 'vitest';
import {
  participationWarnings,
  rollCallExpected,
  travelAuthorizationRequired,
} from './participation.js';

describe('rollCallExpected (M7-D33)', () => {
  it.each([
    ['open', 'yes', true],
    ['open', 'pending', false],
    ['open', 'no', false],
    ['exclusive', 'yes', true],
    ['exclusive', 'pending', true],
    ['exclusive', 'no', false],
  ] as const)('%s event, RSVP %s: %s', (access, rsvp, expected) => {
    expect(rollCallExpected(access, rsvp)).toBe(expected);
  });
});

describe('travelAuthorizationRequired (M7-D11)', () => {
  const event = { requiresTravelAuthorization: true, startsAt: '2027-03-10T08:00:00-03:00' };

  it.each([
    ['17 on the start date', '2009-03-11', true],
    ['18 exactly on the start date', '2009-03-10', false],
    ['already an adult', '1999-01-01', false],
  ])('%s', (_name, birthDate, required) => {
    expect(travelAuthorizationRequired(event, birthDate, 'yes')).toBe(required);
  });

  it.each([
    ['yes', true],
    ['pending', true],
    ['no', false],
  ] as const)('with RSVP %s: %s', (rsvp, required) => {
    expect(travelAuthorizationRequired(event, '2012-05-01', rsvp)).toBe(required);
  });

  it('counts an athlete without a stored birth date as a minor (M4-D23)', () => {
    expect(travelAuthorizationRequired(event, null, 'yes')).toBe(true);
    expect(travelAuthorizationRequired(event, null, 'no')).toBe(false);
    expect(
      travelAuthorizationRequired({ ...event, requiresTravelAuthorization: false }, null, 'yes'),
    ).toBe(false);
  });

  it('is never required when the event does not ask for it', () => {
    const noTrip = { ...event, requiresTravelAuthorization: false };
    expect(travelAuthorizationRequired(noTrip, '2012-05-01', 'yes')).toBe(false);
  });

  it('measures the age on the start date, not on a later day of the event', () => {
    // Turns 18 on the second day: still a minor on the start date.
    expect(travelAuthorizationRequired(event, '2009-03-11', 'yes')).toBe(true);
  });

  it('measures the age on the Rio Verde start date of an event at 22:00 local', () => {
    // 9 March 22:00 local is 10 March in UTC; the 18th birthday is 10 March.
    const night = { ...event, startsAt: '2027-03-10T01:00:00Z' };
    expect(travelAuthorizationRequired(night, '2009-03-10', 'yes')).toBe(true);
  });

  it.each([
    ['2026-02-28T08:00:00-03:00', true],
    ['2026-03-01T08:00:00-03:00', false],
  ])('treats someone born on 29 February as 18 from 1 March (%s)', (startsAt, required) => {
    expect(travelAuthorizationRequired({ ...event, startsAt }, '2008-02-29', 'yes')).toBe(required);
  });
});

describe('participationWarnings (M7-D9)', () => {
  const four = ['individual', 'individual', 'individual', 'individual'] as const;
  const three = ['individual', 'individual', 'individual', 'relay', 'combined'] as const;

  it.each([
    ['u14', four, ['individual_disciplines_over_limit']],
    ['u16', four, ['individual_disciplines_over_limit']],
    ['u14', three, []],
    ['u18', four, []],
    ['adult', four, []],
    [null, four, []],
  ] as const)('category %s: %j', (category, kinds, expected) => {
    expect(participationWarnings(category, kinds)).toEqual(expected);
  });
});

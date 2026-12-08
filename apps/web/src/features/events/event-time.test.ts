import { describe, expect, it } from 'vitest';
import { addHours, eventPeriod, instantOf, wallTimeOf } from './event-time';

describe('event times in America/Sao_Paulo', () => {
  it('reads an instant near midnight as the Rio Verde day, not the UTC one', () => {
    expect(wallTimeOf('2027-01-01T02:30:00.000Z')).toEqual({ date: '2026-12-31', time: '23:30' });
  });

  it('turns what was typed back into the same instant', () => {
    expect(instantOf('2026-12-31', '23:30')).toBe('2027-01-01T02:30:00.000Z');
    expect(instantOf('2027-01-01', '00:00')).toBe('2027-01-01T03:00:00.000Z');
  });

  it('keeps the summer time of past years', () => {
    // Brazil was at UTC-2 in January 2018.
    expect(instantOf('2018-01-15', '10:00')).toBe('2018-01-15T12:00:00.000Z');
  });

  it('adds hours across midnight', () => {
    expect(addHours({ date: '2026-12-31', time: '23:00' }, 2)).toEqual({
      date: '2027-01-01',
      time: '01:00',
    });
  });

  it('writes a one-day event with its day once, even when it ends at midnight', () => {
    expect(eventPeriod('2027-01-01T02:00:00.000Z', '2027-01-01T03:00:00.000Z')).toBe(
      '31/12/2026, 23:00 às 00:00',
    );
  });

  it('writes both days of an event that spans several', () => {
    expect(eventPeriod('2026-12-10T11:00:00.000Z', '2026-12-12T21:00:00.000Z')).toBe(
      '10/12/2026 08:00 a 12/12/2026 18:00',
    );
  });
});

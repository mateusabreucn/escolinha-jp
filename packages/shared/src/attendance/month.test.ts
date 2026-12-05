import { describe, expect, it } from 'vitest';
import {
  ATTENDANCE_CLOSE_DAY,
  isMonthOpen,
  isValidMonth,
  monthCloseAt,
  monthOf,
  monthBounds,
  monthLastOpenDay,
  monthStatus,
  type MonthReopening,
} from './month.js';

const at = (instant: string) => new Date(instant);

describe('months', () => {
  it.each([
    ['2026-01', true],
    ['2026-12', true],
    ['2026-00', false],
    ['2026-13', false],
    ['2026-1', false],
    ['2026-12-01', false],
    ['', false],
  ])('isValidMonth(%j) is %s', (month, valid) => {
    expect(isValidMonth(month)).toBe(valid);
  });

  it('reads the month of a calendar day', () => {
    expect(monthOf('2026-12-04')).toBe('2026-12');
  });
});

describe('monthCloseAt (M6-D11)', () => {
  it('closes on day 5 of the next month', () => {
    expect(ATTENDANCE_CLOSE_DAY).toBe(5);
  });

  // The returned instant is the first closed one: 00:00:00.000 of day 6 in Rio Verde.
  it.each([
    ['2026-11', '2026-12-06T03:00:00.000Z'],
    ['2026-12', '2027-01-06T03:00:00.000Z'],
    ['2027-01', '2027-02-06T03:00:00.000Z'],
    ['2027-02', '2027-03-06T03:00:00.000Z'],
    // Summer time (UTC-02:00) was in force: the offset comes from the time zone.
    ['2018-01', '2018-02-06T02:00:00.000Z'],
  ])('closes %s at %s', (month, instant) => {
    expect(monthCloseAt(month).toISOString()).toBe(instant);
  });

  it.each(['2026-13', '2026-00', '2026-1', '2026-11-01', 'novembro'])(
    'refuses the month %j',
    (month) => {
      expect(() => monthCloseAt(month)).toThrow(/Invalid month/);
    },
  );
});

describe('isMonthOpen (M6-D11, M6-D12)', () => {
  it.each([
    ['during the month', '2026-11-15T12:00:00Z', true],
    ['on day 5, when UTC is already on day 6', '2026-12-06T00:00:00Z', true],
    ['at 23:59:59 of day 5 in Rio Verde', '2026-12-06T02:59:59Z', true],
    ['at 23:59:59.999 of day 5 in Rio Verde', '2026-12-06T02:59:59.999Z', true],
    ['at 00:00:00 of day 6 in Rio Verde', '2026-12-06T03:00:00Z', false],
    ['later on day 6', '2026-12-06T12:00:00Z', false],
  ])('November 2026 %s', (_name, now, open) => {
    expect(isMonthOpen('2026-11', at(now), null)).toBe(open);
  });

  it('closes December in January of the next year', () => {
    expect(isMonthOpen('2026-12', at('2027-01-06T02:59:59.999Z'), null)).toBe(true);
    expect(isMonthOpen('2026-12', at('2027-01-06T03:00:00.000Z'), null)).toBe(false);
  });

  it('keeps a month that has not arrived yet open', () => {
    expect(isMonthOpen('2027-03', at('2026-12-04T12:00:00Z'), null)).toBe(true);
  });

  const now = at('2026-12-10T12:00:00.000Z');
  const reopening: MonthReopening = {
    month: '2026-11',
    closesAt: at('2026-12-15T12:00:00Z'),
    closedAt: null,
  };

  it.each<[string, MonthReopening, boolean]>([
    ['reopens it while closesAt is ahead', reopening, true],
    [
      'reopens it until the last millisecond',
      { ...reopening, closesAt: at('2026-12-10T12:00:00.001Z') },
      true,
    ],
    ['ends at closesAt', { ...reopening, closesAt: now }, false],
    ['is over once expired', { ...reopening, closesAt: at('2026-12-09T12:00:00Z') }, false],
    ['is over after "Fechar mês"', { ...reopening, closedAt: at('2026-12-09T08:00:00Z') }, false],
    ['of another month opens nothing', { ...reopening, month: '2026-10' }, false],
    ['of the same month of another year opens nothing', { ...reopening, month: '2025-11' }, false],
    ['read as stored (first day of the month)', { ...reopening, month: '2026-11-01' }, true],
    [
      'read from JSON (ISO strings)',
      { month: '2026-11', closesAt: '2026-12-15T12:00:00Z', closedAt: null },
      true,
    ],
    [
      'closed, read from JSON',
      { month: '2026-11', closesAt: '2026-12-15T12:00:00Z', closedAt: '2026-12-09T08:00:00Z' },
      false,
    ],
    ['with an unreadable end opens nothing', { ...reopening, closesAt: 'soon' }, false],
  ])('a reopening %s', (_name, active, open) => {
    expect(isMonthOpen('2026-11', now, active)).toBe(open);
  });

  it('stays open before the close whatever the reopening says', () => {
    const closed = { ...reopening, closedAt: at('2026-12-01T00:00:00Z') };
    expect(isMonthOpen('2026-11', at('2026-12-02T12:00:00Z'), closed)).toBe(true);
  });
});

describe('monthLastOpenDay', () => {
  it.each([
    ['2026-11', '2026-12-05'],
    ['2026-12', '2027-01-05'],
    ['2027-02', '2027-03-05'],
  ])('%s takes marks until %s', (month, day) => {
    expect(monthLastOpenDay(month)).toBe(day);
  });

  it('throws for anything but YYYY-MM', () => {
    expect(() => monthLastOpenDay('2026-11-01')).toThrow();
  });
});

describe('monthBounds', () => {
  it.each([
    ['2026-11', '2026-11-01', '2026-11-30'],
    ['2026-12', '2026-12-01', '2026-12-31'],
    ['2028-02', '2028-02-01', '2028-02-29'],
    ['2027-02', '2027-02-01', '2027-02-28'],
  ])('%s runs from %s to %s', (month, first, last) => {
    expect(monthBounds(month)).toEqual({ firstDay: first, lastDay: last });
  });
});

describe('monthStatus (M6-D11, D12)', () => {
  const reopening = (closesAt: string, closedAt: string | null = null) => ({
    month: '2026-11-01',
    closesAt,
    closedAt,
  });

  it('is open until the end of day 5 of the next month in Rio Verde', () => {
    expect(monthStatus('2026-11', new Date('2026-12-06T02:59:59.999Z'), null)).toBe('open');
    expect(monthStatus('2026-11', new Date('2026-12-06T03:00:00Z'), null)).toBe('closed');
  });

  it('is reopened while a reopening is active, and closed once it ends', () => {
    const now = new Date('2026-12-08T15:00:00Z');
    expect(monthStatus('2026-11', now, reopening('2026-12-15T15:00:00Z'))).toBe('reopened');
    expect(monthStatus('2026-11', now, reopening('2026-12-08T15:00:00Z'))).toBe('closed');
    expect(
      monthStatus('2026-11', now, reopening('2026-12-15T15:00:00Z', '2026-12-08T14:00:00Z')),
    ).toBe('closed');
  });

  it('ignores a reopening of another month', () => {
    const now = new Date('2026-12-08T15:00:00Z');
    const october = { month: '2026-10-01', closesAt: '2026-12-15T15:00:00Z', closedAt: null };
    expect(monthStatus('2026-11', now, october)).toBe('closed');
  });
});

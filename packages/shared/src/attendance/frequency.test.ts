import { describe, expect, it } from 'vitest';
import {
  dailyFrequency,
  isBelowThreshold,
  monthlySummary,
  type DailyFrequencyRecord,
} from './frequency.js';
import type { AttendanceStatus } from './labels.js';

type Status = AttendanceStatus | null;

const kept = (status: Status): DailyFrequencyRecord => ({
  effectiveStatus: status,
  removedAt: null,
});
const removed = (status: Status): DailyFrequencyRecord => ({
  effectiveStatus: status,
  removedAt: new Date('2026-12-02T12:00:00Z'),
});

/** The days of a month: so many present, absent and excused. */
function days(present: number, absent: number, excused = 0): Status[] {
  return [
    ...Array<Status>(present).fill('present'),
    ...Array<Status>(absent).fill('absent'),
    ...Array<Status>(excused).fill('excused'),
  ];
}

describe('dailyFrequency (M6-D17)', () => {
  it.each<[string, DailyFrequencyRecord[], Status]>([
    ['no session that day', [], null],
    ['only records with no status', [kept(null), kept(null)], null],
    ['one present', [kept('present')], 'present'],
    ['one absent', [kept('absent')], 'absent'],
    ['one excused', [kept('excused')], 'excused'],
    ['a present plus an excused session', [kept('excused'), kept('present')], 'present'],
    ['a present plus an absent session', [kept('absent'), kept('present')], 'present'],
    ['every session excused', [kept('excused'), kept('excused')], 'excused'],
    ['an excused plus an absent session', [kept('excused'), kept('absent')], 'absent'],
    ['a not marked record next to an excused one', [kept(null), kept('excused')], 'excused'],
    ['a not marked record next to an absent one', [kept('absent'), kept(null)], 'absent'],
    ['a removed present record', [removed('present'), kept('absent')], 'absent'],
    ['a removed absent record', [removed('absent'), kept('excused')], 'excused'],
    ['only removed records', [removed('present'), removed('absent')], null],
  ])('%s', (_name, records, expected) => {
    expect(dailyFrequency(records)).toBe(expected);
  });

  it('reads a removal time that arrived as an ISO string', () => {
    expect(
      dailyFrequency([{ effectiveStatus: 'present', removedAt: '2026-12-02T12:00:00Z' }]),
    ).toBeNull();
  });
});

describe('monthlySummary (M6-D18)', () => {
  it('has no percentage for a month with no expected day', () => {
    expect(monthlySummary([])).toEqual({
      present: 0,
      absent: 0,
      excused: 0,
      expectedDays: 0,
      percentage: null,
    });
  });

  it('counts the days and leaves out the ones that were not expected', () => {
    expect(monthlySummary(['present', null, 'present', 'absent', 'excused', null])).toEqual({
      present: 2,
      absent: 1,
      excused: 1,
      expectedDays: 4,
      percentage: 67,
    });
  });

  it('has no percentage when every expected day is excused (denominator 0)', () => {
    expect(monthlySummary(days(0, 0, 3))).toEqual({
      present: 0,
      absent: 0,
      excused: 3,
      expectedDays: 3,
      percentage: null,
    });
  });

  it.each([
    [0, 4, 0, 0],
    [4, 0, 0, 100],
    [4, 0, 5, 100],
    [1, 2, 0, 33],
    [2, 1, 0, 67],
    [1, 7, 0, 13], // 12.5 %
    [119, 81, 0, 60], // 59.5 %
    [23, 17, 0, 58], // 57.5 %, which a floating point product puts just under the half
    [1, 199, 0, 1], // 0.5 %
    [3, 2, 7, 60],
  ])('%i present, %i absent, %i excused is %i %%', (present, absent, excused, percentage) => {
    expect(monthlySummary(days(present, absent, excused)).percentage).toBe(percentage);
  });
});

describe('isBelowThreshold (M6-D18)', () => {
  const below = (present: number, absent: number, excused: number, threshold: number, min = 3) =>
    isBelowThreshold(monthlySummary(days(present, absent, excused)), threshold, min);

  it('compares the exact fraction: 59.5 % is below 60 although it shows 60 %', () => {
    expect(monthlySummary(days(119, 81)).percentage).toBe(60);
    expect(below(119, 81, 0, 60)).toBe(true);
  });

  it.each([
    [3, 2, 60],
    [29, 21, 58], // 29/50 * 100 is 57.99999999999999 in floating point
    [7, 18, 28], // 7/25 * 100 is 28.000000000000004
    [1, 99, 1],
    [4, 0, 100],
  ])('%i present and %i absent is not below a threshold of exactly %i %%', (p, a, threshold) => {
    expect(below(p, a, 0, threshold)).toBe(false);
  });

  it.each([
    [2, 2, 60],
    [28, 22, 58],
    [30, 1, 100],
    [0, 3, 1],
  ])('%i present and %i absent is below %i %%', (p, a, threshold) => {
    expect(below(p, a, 0, threshold)).toBe(true);
  });

  it('does not apply with fewer expected days than the minimum', () => {
    expect(below(0, 2, 0, 60, 3)).toBe(false);
    expect(below(0, 3, 0, 60, 3)).toBe(true);
  });

  it('counts excused days as expected days for the minimum', () => {
    expect(below(0, 1, 2, 60, 3)).toBe(true);
  });

  it('is never below when the denominator is 0', () => {
    expect(below(0, 0, 5, 60, 3)).toBe(false);
    expect(below(0, 0, 0, 60, 0)).toBe(false);
  });
});

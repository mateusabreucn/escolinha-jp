import { describe, expect, it } from 'vitest';
import { countedStatus, incompleteRecords, isRollCallTaken } from './counted-status.js';
import { dailyFrequency, isBelowThreshold, monthlySummary } from './frequency.js';
import type { AttendanceStatus } from './labels.js';

type Status = AttendanceStatus | null;

const kept = (status: Status) => ({ status, removedAt: null });
const removed = (status: Status) => ({ status, removedAt: new Date('2026-11-10T12:00:00Z') });

describe('isRollCallTaken (M6-D17)', () => {
  it.each<[string, ReturnType<typeof kept | typeof removed>[], boolean]>([
    ['somebody present', [kept(null), kept('present')], true],
    ['somebody absent', [kept('absent'), kept(null)], true],
    ['no record', [], false],
    ['nobody marked', [kept(null), kept(null)], false],
    ['only excused marks ("Afastado" included)', [kept('excused'), kept(null)], false],
    ['a removed present record', [removed('present'), kept(null)], false],
    ['a removed absent record', [removed('absent'), kept('excused')], false],
  ])('%s', (_name, records, taken) => {
    expect(isRollCallTaken(records)).toBe(taken);
  });

  it('reads a removal time that arrived as an ISO string', () => {
    expect(isRollCallTaken([{ status: 'present', removedAt: '2026-11-10T12:00:00Z' }])).toBe(false);
  });
});

describe('countedStatus (M6-D15, D17)', () => {
  /** The first instant November 2026 is closed: 00:00 of 6 December in Rio Verde. */
  const NOVEMBER_CLOSE = new Date('2026-12-06T03:00:00.000Z');
  const BEFORE_CLOSE = new Date('2026-12-06T02:59:59.999Z');
  const DATE = '2026-11-10';
  const covering = [{ fromDate: '2026-11-09', toDate: '2026-11-11' }];

  const counted = (status: Status, now: Date, rollCallTaken = true, date = DATE) =>
    countedStatus({ status }, [], date, { rollCallTaken, now });

  it('counts a blank record of a taken roll call as absent from the deadline on', () => {
    expect(counted(null, NOVEMBER_CLOSE)).toBe('absent');
  });

  it('ignores it until the last millisecond of day 5 in Rio Verde', () => {
    expect(counted(null, BEFORE_CLOSE)).toBeNull();
  });

  it('keeps counting it long after the deadline', () => {
    expect(counted(null, new Date('2027-06-01T12:00:00Z'))).toBe('absent');
  });

  it('uses the deadline of December in January of the next year', () => {
    const december = (now: string) => counted(null, new Date(now), true, '2026-12-31');
    expect(december('2027-01-01T12:00:00Z')).toBeNull();
    expect(december('2027-01-06T02:59:59.999Z')).toBeNull();
    expect(december('2027-01-06T03:00:00.000Z')).toBe('absent');
  });

  it('counts a blank record for nobody when the roll call was not taken', () => {
    expect(counted(null, NOVEMBER_CLOSE, false)).toBeNull();
  });

  it.each(['present', 'absent', 'excused'] as const)('keeps a %s mark', (status) => {
    expect(counted(status, NOVEMBER_CLOSE)).toBe(status);
  });

  it('is excused when an accepted justification covers the day of a taken roll call', () => {
    expect(
      countedStatus({ status: null }, covering, DATE, { rollCallTaken: true, now: NOVEMBER_CLOSE }),
    ).toBe('excused');
  });

  describe.each([
    ['before the deadline', BEFORE_CLOSE],
    ['after it', NOVEMBER_CLOSE],
  ])('a roll call that was not taken, %s', (_when, now) => {
    it.each<[string, Status, typeof covering]>([
      ['an excused mark ("Afastado" included)', 'excused', []],
      ['a blank record with an accepted justification', null, covering],
      ['an excused mark with an accepted justification', 'excused', covering],
    ])('counts %s for nobody', (_name, status, accepted) => {
      expect(countedStatus({ status }, accepted, DATE, { rollCallTaken: false, now })).toBeNull();
    });
  });

  it('adds no expected day that would reach the minimum of the low attendance alert', () => {
    const day = (status: Status, rollCallTaken: boolean) =>
      dailyFrequency([
        { countedStatus: counted(status, NOVEMBER_CLOSE, rollCallTaken), removedAt: null },
      ]);
    const summary = monthlySummary([
      day('present', true),
      day('absent', true),
      day('excused', false),
    ]);

    expect(summary).toMatchObject({ expectedDays: 2, excused: 0, percentage: 50 });
    expect(isBelowThreshold(summary, 60, 3)).toBe(false);
  });
});

describe('incompleteRecords ("chamada incompleta", M6-D17)', () => {
  const statuses: Status[] = ['present', null, 'excused', null, 'absent'];

  it.each(['open', 'reopened'] as const)(
    'counts the records with no status while the month is %s',
    (month) => {
      expect(incompleteRecords(statuses, month)).toBe(2);
    },
  );

  it('counts none in a closed month', () => {
    expect(incompleteRecords(statuses, 'closed')).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import {
  MAX_JUSTIFICATION_DAYS_AHEAD,
  MAX_JUSTIFICATION_PERIOD_DAYS,
  justificationPeriodErrors,
  justificationPeriodMonths,
} from './justification-period.js';

const TODAY = '2026-12-04';
const OPEN = ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];

const errors = (from: string, to: string, openMonths: readonly string[] = OPEN) =>
  justificationPeriodErrors(from, to, TODAY, openMonths);

describe('justification period limits', () => {
  it('exports the two constants Mateus may change', () => {
    expect(MAX_JUSTIFICATION_PERIOD_DAYS).toBe(31);
    expect(MAX_JUSTIFICATION_DAYS_AHEAD).toBe(60);
  });
});

describe('justificationPeriodMonths', () => {
  it.each([
    ['2026-12-04', '2026-12-04', ['2026-12']],
    ['2026-11-28', '2026-12-03', ['2026-11', '2026-12']],
    ['2026-12-30', '2027-01-02', ['2026-12', '2027-01']],
    ['2027-01-31', '2027-03-02', ['2027-01', '2027-02', '2027-03']],
  ])('lists the months from %s to %s', (from, to, months) => {
    expect(justificationPeriodMonths(from, to)).toEqual(months);
  });

  it.each([
    ['2026-12-05', '2026-12-04'],
    ['2026-02-30', '2026-03-02'],
    ['0001-01-01', '9999-12-31'],
  ])('lists nothing for the period %s to %s, which is not acceptable', (from, to) => {
    expect(justificationPeriodMonths(from, to)).toEqual([]);
  });
});

describe('justificationPeriodErrors (M6-D14)', () => {
  it('accepts a single day', () => {
    expect(errors('2026-12-04', '2026-12-04')).toEqual([]);
  });

  it('refuses an end before the start', () => {
    expect(errors('2026-12-05', '2026-12-04')).toEqual(['to_before_from']);
  });

  it.each([
    ['2026-12-01', '2026-12-31', []], // 31 days
    ['2026-12-01', '2027-01-01', ['period_too_long']], // 32 days
  ])('from %s to %s gives %j', (from, to, expected) => {
    expect(errors(from, to)).toEqual(expected);
  });

  it.each([
    ['2027-02-02', []], // 60 days after 2026-12-04
    ['2027-02-03', ['too_far_ahead']], // 61 days
  ])('a period ending on %s gives %j', (to, expected) => {
    expect(errors('2027-01-30', to)).toEqual(expected);
  });

  it('accepts a period in the past while its month is open', () => {
    expect(errors('2026-11-02', '2026-11-03')).toEqual([]);
  });

  it('accepts a period crossing months when both are open', () => {
    expect(errors('2026-11-28', '2026-12-03')).toEqual([]);
  });

  it.each([
    ['only the first month is open', ['2026-11']],
    ['only the second month is open', ['2026-12']],
    ['no month is open', []],
  ])('refuses a period crossing months when %s', (_name, openMonths) => {
    expect(errors('2026-11-28', '2026-12-03', openMonths)).toEqual(['month_closed']);
  });

  it('checks the month in the middle of a period', () => {
    expect(errors('2027-01-31', '2027-02-01', ['2027-01', '2027-02'])).toEqual([]);
    expect(
      justificationPeriodErrors('2027-01-31', '2027-03-02', '2027-01-30', ['2027-01', '2027-03']),
    ).toEqual(['month_closed']);
  });

  it.each([
    ['2026-02-30', '2026-03-02'],
    ['2026-12-04', '2027-02-29'],
    ['2026-13-01', '2026-13-02'],
    ['2026-11-31', '2026-12-01'],
    ['04/12/2026', '2026-12-04'],
    ['2026-12-04', ''],
  ])('refuses the impossible dates %j to %j', (from, to) => {
    expect(errors(from, to)).toEqual(['invalid_date']);
  });

  it('accepts 29 February of a leap year', () => {
    expect(
      justificationPeriodErrors('2028-02-29', '2028-02-29', '2028-02-20', ['2028-02']),
    ).toEqual([]);
  });

  it('reports every broken rule at once', () => {
    expect(errors('2027-01-01', '2027-02-03')).toEqual(['period_too_long', 'too_far_ahead']);
    expect(errors('2027-01-30', '2027-02-03', [])).toEqual(['too_far_ahead', 'month_closed']);
  });

  it('refuses to judge a period against a day that does not exist', () => {
    expect(() => justificationPeriodErrors('2026-12-04', '2026-12-04', '2026-12-32', OPEN)).toThrow(
      /Invalid date/,
    );
  });
});

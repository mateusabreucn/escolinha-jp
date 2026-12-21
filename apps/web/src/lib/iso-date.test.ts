import { describe, expect, it } from 'vitest';
import { fromLocalDate, isoToText, maskDateText, textToIso, toLocalDate } from './iso-date';

describe('maskDateText', () => {
  it.each([
    ['', ''],
    ['0', '0'],
    ['01', '01'],
    ['010', '01/0'],
    ['0103', '01/03'],
    ['01032', '01/03/2'],
    ['01/03/2010', '01/03/2010'],
    ['0103201099', '01/03/2010'],
    ['ab01c03', '01/03'],
    ['2010-03-01', '01/03/2010'],
  ])('masks %j as %j', (typed, shown) => {
    expect(maskDateText(typed)).toBe(shown);
  });
});

describe('textToIso', () => {
  it('turns a complete real date into YYYY-MM-DD', () => {
    expect(textToIso('01/03/2010')).toBe('2010-03-01');
    expect(textToIso('29/02/2020')).toBe('2020-02-29');
  });

  it.each(['', '01/03', '31/02/2020', '29/02/2021', '00/01/2020', '10/13/2020', '01/03/0010'])(
    'refuses %j',
    (text) => {
      expect(textToIso(text)).toBeNull();
    },
  );
});

describe('isoToText', () => {
  it('shows an ISO day as dd/mm/aaaa and anything else as empty', () => {
    expect(isoToText('2010-03-01')).toBe('01/03/2010');
    expect(isoToText('')).toBe('');
    expect(isoToText('nope')).toBe('');
  });
});

describe('local dates', () => {
  it('round-trips a day without shifting it, whatever the time zone', () => {
    for (const iso of ['2010-03-01', '2024-12-31', '2024-01-01', '1999-10-17']) {
      expect(fromLocalDate(toLocalDate(iso))).toBe(iso);
    }
  });

  it('builds the date at local midnight', () => {
    const date = toLocalDate('2010-03-01');
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()]).toEqual([
      2010, 2, 1, 0,
    ]);
  });
});

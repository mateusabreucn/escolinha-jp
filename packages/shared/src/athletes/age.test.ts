import { describe, expect, it } from 'vitest';
import { ageInYear, categoryFor, isMinorOn } from './age.js';

const categories = [
  { id: 'ini', name: 'Iniciação', ageMin: null, ageMax: 11, position: 1, active: true },
  { id: 's14', name: 'Sub-14', ageMin: 12, ageMax: 13, position: 2, active: true },
  { id: 's16', name: 'Sub-16', ageMin: 14, ageMax: 15, position: 3, active: true },
  { id: 's18', name: 'Sub-18', ageMin: 16, ageMax: 17, position: 4, active: true },
  { id: 'adu', name: 'Adulto', ageMin: 23, ageMax: null, position: 7, active: true },
];

describe('ageInYear', () => {
  it('is the reference year minus the birth year, whatever the birthday', () => {
    expect(ageInYear('2012-01-01', 2026)).toBe(14);
    expect(ageInYear('2012-12-31', 2026)).toBe(14);
  });

  it('rejects a malformed or impossible birth date', () => {
    expect(() => ageInYear('12/05/2012', 2026)).toThrow();
    expect(() => ageInYear('2012-02-30', 2026)).toThrow();
  });
});

describe('categoryFor', () => {
  it('returns the category at each edge of every range', () => {
    expect(categoryFor('2026-01-01', categories, 2026)?.id).toBe('ini'); // age 0, open lower bound
    expect(categoryFor('2015-06-10', categories, 2026)?.id).toBe('ini'); // 11
    expect(categoryFor('2014-06-10', categories, 2026)?.id).toBe('s14'); // 12
    expect(categoryFor('2013-06-10', categories, 2026)?.id).toBe('s14'); // 13
    expect(categoryFor('2012-06-10', categories, 2026)?.id).toBe('s16'); // 14
    expect(categoryFor('2011-06-10', categories, 2026)?.id).toBe('s16'); // 15
    expect(categoryFor('2010-06-10', categories, 2026)?.id).toBe('s18'); // 16
    expect(categoryFor('2009-06-10', categories, 2026)?.id).toBe('s18'); // 17
    expect(categoryFor('2003-06-10', categories, 2026)?.id).toBe('adu'); // 23, open upper bound
    expect(categoryFor('1950-06-10', categories, 2026)?.id).toBe('adu');
  });

  it('uses the birth year only: a birthday late in December already counts for the year', () => {
    // Born on 31 Dec 2014 is only 11 years old on 1 Jan 2026, but the age in the year is 12.
    expect(categoryFor('2014-12-31', categories, 2026)?.id).toBe('s14');
    expect(categoryFor('2015-12-31', categories, 2026)?.id).toBe('ini');
  });

  it('returns null when no active category contains the age', () => {
    const gap = categories.filter((category) => category.id !== 's16');
    expect(categoryFor('2012-06-10', gap, 2026)).toBeNull();
    expect(categoryFor('2012-06-10', [], 2026)).toBeNull();
  });

  it('ignores inactive categories', () => {
    const withInactive = categories.map((category) =>
      category.id === 's16' ? { ...category, active: false } : category,
    );
    expect(categoryFor('2012-06-10', withInactive, 2026)).toBeNull();
  });

  it('prefers the lowest position when ranges overlap', () => {
    const overlapping = [
      { id: 'b', name: 'B', ageMin: 10, ageMax: 20, position: 2, active: true },
      { id: 'a', name: 'A', ageMin: 12, ageMax: 14, position: 1, active: true },
    ];
    expect(categoryFor('2013-06-10', overlapping, 2026)?.id).toBe('a');
  });
});

describe('isMinorOn', () => {
  it('is a minor the day before the 18th birthday', () => {
    expect(isMinorOn('2008-05-20', '2026-05-19')).toBe(true);
  });

  it('is an adult on the 18th birthday itself and after', () => {
    expect(isMinorOn('2008-05-20', '2026-05-20')).toBe(false);
    expect(isMinorOn('2008-05-20', '2026-05-21')).toBe(false);
  });

  it('turns 18 on 1 March when born on 29 February', () => {
    expect(isMinorOn('2008-02-29', '2026-02-28')).toBe(true);
    expect(isMinorOn('2008-02-29', '2026-03-01')).toBe(false);
  });

  it('is a minor on the day of birth', () => {
    expect(isMinorOn('2026-05-20', '2026-05-20')).toBe(true);
  });

  it('rejects malformed dates', () => {
    expect(() => isMinorOn('2008-5-20', '2026-05-20')).toThrow();
    expect(() => isMinorOn('2008-05-20', 'today')).toThrow();
  });
});

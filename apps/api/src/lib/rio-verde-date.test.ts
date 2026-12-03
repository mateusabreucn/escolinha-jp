import { describe, expect, it } from 'vitest';
import { localDay, localYear } from './rio-verde-date.js';

// Rio Verde (GO) keeps UTC-03:00 all year, so 03:00 UTC is midnight there.

describe('localDay', () => {
  it('returns the calendar day in Rio Verde as YYYY-MM-DD', () => {
    expect(localDay(new Date('2026-11-25T15:00:00Z'))).toBe('2026-11-25');
  });

  it('is still the previous day when UTC has already moved on', () => {
    // 2026-11-26T01:00Z is 25 November, 22:00 in Rio Verde.
    expect(localDay(new Date('2026-11-26T01:00:00Z'))).toBe('2026-11-25');
  });

  it('turns to the next day exactly at 03:00 UTC', () => {
    expect(localDay(new Date('2026-11-26T02:59:59Z'))).toBe('2026-11-25');
    expect(localDay(new Date('2026-11-26T03:00:00Z'))).toBe('2026-11-26');
  });

  it('crosses the year end in Rio Verde before UTC', () => {
    // 2026-12-31 at 23:30 in Rio Verde is 2027-01-01 02:30 UTC.
    expect(localDay(new Date('2027-01-01T02:30:00Z'))).toBe('2026-12-31');
  });
});

describe('localYear', () => {
  it('returns the year in Rio Verde', () => {
    expect(localYear(new Date('2026-06-15T12:00:00Z'))).toBe(2026);
  });

  it('keeps the old year on 31 December at 22:00 in Rio Verde', () => {
    // 2027-01-01T01:00Z is 31 December 2026, 22:00 in Rio Verde.
    expect(localYear(new Date('2027-01-01T01:00:00Z'))).toBe(2026);
  });

  it('turns to the new year at 03:00 UTC on 1 January', () => {
    expect(localYear(new Date('2027-01-01T02:59:59Z'))).toBe(2026);
    expect(localYear(new Date('2027-01-01T03:00:00Z'))).toBe(2027);
  });
});

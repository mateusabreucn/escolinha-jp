import { describe, expect, it } from 'vitest';
import { addDays, newsWindow, NEWS_DAYS_AHEAD, NEWS_DAYS_BEHIND } from './news-window.js';

describe('addDays', () => {
  it('moves a calendar day forward and back across month and year ends', () => {
    expect(addDays('2026-12-14', 7)).toBe('2026-12-21');
    expect(addDays('2026-12-14', -14)).toBe('2026-11-30');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });
});

describe('newsWindow (DEV-178, M10 D2)', () => {
  it('spans the last 14 days and the next 7, both ends included', () => {
    expect(NEWS_DAYS_BEHIND).toBe(14);
    expect(NEWS_DAYS_AHEAD).toBe(7);
    expect(newsWindow(new Date('2026-12-14T15:00:00Z'))).toEqual({
      from: '2026-11-30',
      to: '2026-12-21',
    });
  });

  it('follows the Rio Verde calendar day, not the UTC one', () => {
    // 02:00 UTC on the 15th is 23:00 on the 14th in Rio Verde.
    expect(newsWindow(new Date('2026-12-15T02:00:00Z'))).toEqual({
      from: '2026-11-30',
      to: '2026-12-21',
    });
    // 03:00 UTC on the 15th is midnight: the 15th has begun.
    expect(newsWindow(new Date('2026-12-15T03:00:00Z'))).toEqual({
      from: '2026-12-01',
      to: '2026-12-22',
    });
  });
});

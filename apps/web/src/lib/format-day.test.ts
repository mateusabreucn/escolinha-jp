import { describe, expect, it } from 'vitest';
import { formatDay, todayInBrazil } from './format-day';

describe('formatDay', () => {
  it('writes a calendar day as dd/mm/aaaa', () => {
    expect(formatDay('2026-11-20')).toBe('20/11/2026');
  });
});

describe('todayInBrazil', () => {
  it('uses the Rio Verde calendar day, not the UTC one', () => {
    expect(todayInBrazil(new Date('2026-11-21T01:30:00Z'))).toBe('2026-11-20');
    expect(todayInBrazil(new Date('2026-11-20T15:00:00Z'))).toBe('2026-11-20');
  });
});

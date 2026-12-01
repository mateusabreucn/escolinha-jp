import { describe, expect, it } from 'vitest';
import { isMemberOn } from './membership.js';

describe('isMemberOn', () => {
  const open = { joinedAt: '2026-11-10', leftAt: null };
  const closed = { joinedAt: '2026-11-10', leftAt: '2026-11-20' };

  it('is true on the joined day', () => {
    expect(isMemberOn(open, '2026-11-10')).toBe(true);
    expect(isMemberOn(closed, '2026-11-10')).toBe(true);
  });

  it('is false the day before joining', () => {
    expect(isMemberOn(open, '2026-11-09')).toBe(false);
    expect(isMemberOn(closed, '2026-11-09')).toBe(false);
  });

  it('is false on the left day', () => {
    expect(isMemberOn(closed, '2026-11-20')).toBe(false);
  });

  it('is true the day before the left day', () => {
    expect(isMemberOn(closed, '2026-11-19')).toBe(true);
  });

  it('is false after the left day', () => {
    expect(isMemberOn(closed, '2026-12-01')).toBe(false);
  });

  it('stays true on any later day while open', () => {
    expect(isMemberOn(open, '2030-01-01')).toBe(true);
  });

  it('treats an undefined or empty leftAt as open', () => {
    expect(isMemberOn({ joinedAt: '2026-11-10' }, '2026-12-01')).toBe(true);
    expect(isMemberOn({ joinedAt: '2026-11-10', leftAt: undefined }, '2026-12-01')).toBe(true);
    expect(isMemberOn({ joinedAt: '2026-11-10', leftAt: '' }, '2026-12-01')).toBe(true);
  });
});

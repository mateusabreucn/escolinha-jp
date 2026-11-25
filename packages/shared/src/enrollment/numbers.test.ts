import { describe, expect, it } from 'vitest';
import { formatProtocol, formatRegistration } from './numbers.js';

describe('formatProtocol', () => {
  it('pads the number to four digits after the year', () => {
    expect(formatProtocol(2026, 43)).toBe('INS-2026-0043');
    expect(formatProtocol(2026, 1)).toBe('INS-2026-0001');
  });

  it('keeps counting past four digits without truncating', () => {
    expect(formatProtocol(2027, 10000)).toBe('INS-2027-10000');
  });

  it('rejects a non-positive or non-integer number and an invalid year', () => {
    expect(() => formatProtocol(2026, 0)).toThrow();
    expect(() => formatProtocol(2026, 1.5)).toThrow();
    expect(() => formatProtocol(26, 1)).toThrow();
  });
});

describe('formatRegistration', () => {
  it('shows at least three digits after the hash', () => {
    expect(formatRegistration(1)).toBe('#001');
    expect(formatRegistration(42)).toBe('#042');
    expect(formatRegistration(999)).toBe('#999');
  });

  it('grows beyond three digits', () => {
    expect(formatRegistration(1000)).toBe('#1000');
  });

  it('rejects a non-positive or non-integer number', () => {
    expect(() => formatRegistration(0)).toThrow();
    expect(() => formatRegistration(-3)).toThrow();
    expect(() => formatRegistration(2.5)).toThrow();
  });
});

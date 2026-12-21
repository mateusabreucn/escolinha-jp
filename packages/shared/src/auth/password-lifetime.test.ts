import { describe, expect, it } from 'vitest';
import {
  PASSWORD_HISTORY_SIZE,
  PASSWORD_LIFETIME_YEARS,
  PASSWORD_REUSED_MESSAGE,
  isPasswordExpired,
  passwordExpiresAt,
} from './password-lifetime.js';

describe('password lifetime', () => {
  it('keeps a password for one year and remembers the last 5', () => {
    expect(PASSWORD_LIFETIME_YEARS).toBe(1);
    expect(PASSWORD_HISTORY_SIZE).toBe(5);
  });

  it('expires one calendar year after the password is set, at the same instant', () => {
    const setAt = new Date('2026-12-19T15:30:00.000Z');
    expect(passwordExpiresAt(setAt).toISOString()).toBe('2027-12-19T15:30:00.000Z');
  });

  it('crosses a leap day by calendar year, not 365 days', () => {
    const setAt = new Date('2027-03-01T00:00:00.000Z');
    expect(passwordExpiresAt(setAt).toISOString()).toBe('2028-03-01T00:00:00.000Z');
  });

  it('does not change the date it is given', () => {
    const setAt = new Date('2026-12-19T15:30:00.000Z');
    passwordExpiresAt(setAt);
    expect(setAt.toISOString()).toBe('2026-12-19T15:30:00.000Z');
  });

  it('refuses a reused password without saying which one matched', () => {
    expect(PASSWORD_REUSED_MESSAGE).toMatch(/últimas 5 senhas/);
    expect(PASSWORD_REUSED_MESSAGE).not.toMatch(/atual|anterior/);
  });
});

describe('isPasswordExpired', () => {
  const now = new Date('2026-12-19T15:00:00.000Z');

  it('is expired when the expiry date has passed', () => {
    expect(isPasswordExpired(new Date('2026-12-19T14:59:59.999Z'), now)).toBe(true);
  });

  it('is expired at the exact instant of the expiry date', () => {
    expect(isPasswordExpired(new Date('2026-12-19T15:00:00.000Z'), now)).toBe(true);
  });

  it('is not expired while the expiry date is in the future', () => {
    expect(isPasswordExpired(new Date('2026-12-19T15:00:00.001Z'), now)).toBe(false);
  });

  it('is not expired when no date is stored (an invited user)', () => {
    expect(isPasswordExpired(null, now)).toBe(false);
  });
});

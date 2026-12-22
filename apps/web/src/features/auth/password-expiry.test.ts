import { describe, expect, it } from 'vitest';
import {
  daysUntilExpiry,
  expiryMessage,
  formatExpiryDate,
  isExpiringSoon,
  PASSWORD_EXPIRY_NOTICE_DAYS,
} from './password-expiry';

/** 22/12/2026, 09:00 in Brasília. */
const NOW = new Date('2026-12-22T12:00:00.000Z');

describe('password expiry', () => {
  it('warns with fewer than 15 days left', () => {
    expect(PASSWORD_EXPIRY_NOTICE_DAYS).toBe(15);
    expect(isExpiringSoon(14)).toBe(true);
    expect(isExpiringSoon(0)).toBe(true);
    expect(isExpiringSoon(15)).toBe(false);
    expect(isExpiringSoon(16)).toBe(false);
  });

  it('counts calendar days in Brasília, not in UTC', () => {
    expect(daysUntilExpiry('2027-01-05T15:00:00.000Z', NOW)).toBe(14);
    expect(daysUntilExpiry('2027-01-07T15:00:00.000Z', NOW)).toBe(16);
    // 06/01 02:00 UTC is still 05/01 in Brasília.
    expect(daysUntilExpiry('2027-01-06T02:00:00.000Z', NOW)).toBe(14);
    // 23/12 01:00 UTC is still 22/12 in Brasília.
    expect(daysUntilExpiry('2027-01-05T15:00:00.000Z', new Date('2026-12-23T01:00:00.000Z'))).toBe(
      14,
    );
  });

  it('writes the date as dd/mm/aaaa in Brasília', () => {
    expect(formatExpiryDate('2027-01-06T02:00:00.000Z')).toBe('05/01/2027');
  });

  it.each([
    [14, 'Sua senha vence em 14 dias.'],
    [2, 'Sua senha vence em 2 dias.'],
    [1, 'Sua senha vence amanhã.'],
    [0, 'Sua senha vence hoje.'],
    [-1, 'Sua senha vence hoje.'],
  ])('says %i days as "%s"', (days, message) => {
    expect(expiryMessage(days)).toBe(message);
  });
});

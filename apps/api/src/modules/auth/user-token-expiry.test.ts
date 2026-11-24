import { describe, expect, it } from 'vitest';
import { userTokenExpiresAt } from './user-token-expiry.js';

const NOW = new Date('2026-11-24T12:00:00.000Z');

describe('user token lifetime (M3-D6)', () => {
  it('keeps an invite valid for 7 days', () => {
    expect(userTokenExpiresAt('invite', NOW).toISOString()).toBe('2026-12-01T12:00:00.000Z');
  });

  it('keeps a password reset valid for 1 hour', () => {
    expect(userTokenExpiresAt('password_reset', NOW).toISOString()).toBe(
      '2026-11-24T13:00:00.000Z',
    );
  });
});

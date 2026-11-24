import { describe, expect, it } from 'vitest';
import { isSuppressed, maxAttempts, retryDelayMs, stripToken } from './email.policy.js';

describe('isSuppressed', () => {
  const allowlist = ['team@example.org'];

  it('lets production send to anyone, whatever the allowlist', () => {
    expect(isSuppressed({ appEnv: 'production', driver: 'resend', allowlist, to: 'x@y.com' })).toBe(
      false,
    );
  });

  it.each(['development', 'test', 'staging'] as const)(
    'suppresses a recipient outside the allowlist in %s',
    (appEnv) => {
      expect(isSuppressed({ appEnv, driver: 'resend', allowlist, to: 'x@y.com' })).toBe(true);
      expect(isSuppressed({ appEnv, driver: 'resend', allowlist: [], to: 'x@y.com' })).toBe(true);
    },
  );

  it('sends to an allowlisted recipient, ignoring case and spaces', () => {
    expect(
      isSuppressed({ appEnv: 'staging', driver: 'resend', allowlist, to: ' Team@Example.org ' }),
    ).toBe(false);
  });

  it('does not suppress with the log driver, which sends nothing', () => {
    expect(
      isSuppressed({ appEnv: 'development', driver: 'log', allowlist: [], to: 'x@y.com' }),
    ).toBe(false);
  });
});

describe('retryDelayMs', () => {
  it('doubles the wait after each failed attempt', () => {
    expect([1, 2, 3, 4].map(retryDelayMs)).toEqual([30_000, 60_000, 120_000, 240_000]);
  });

  it('allows five attempts', () => {
    expect(maxAttempts).toBe(5);
  });
});

describe('stripToken', () => {
  it('removes only the token', () => {
    expect(stripToken({ token: 'secret', recipientName: 'Maria' })).toEqual({
      recipientName: 'Maria',
    });
  });

  it('leaves a payload without a token, or no payload, alone', () => {
    expect(stripToken({ a: 1 })).toEqual({ a: 1 });
    expect(stripToken(null)).toBeNull();
  });
});

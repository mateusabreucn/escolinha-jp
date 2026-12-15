import { describe, expect, it } from 'vitest';
import {
  isSuppressed,
  maxAttempts,
  nextQuotaResetAt,
  retryDelayMs,
  stripReport,
  stripToken,
} from './email.policy.js';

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

describe('stripReport (M6-D21)', () => {
  it('keeps only the month', () => {
    expect(
      stripReport({ month: '2026-11', athletes: [{ fullName: 'Maria' }], totals: {} }),
    ).toEqual({ month: '2026-11' });
  });

  it('keeps nothing when there is no readable month', () => {
    expect(stripReport({ month: 'Maria', athletes: [] })).toBeNull();
    expect(stripReport({ athletes: [] })).toBeNull();
    expect(stripReport(null)).toBeNull();
    expect(stripReport('2026-11')).toBeNull();
  });
});

describe('nextQuotaResetAt', () => {
  it('is the next midnight UTC plus a minute of margin', () => {
    expect(nextQuotaResetAt(new Date('2026-11-24T13:45:10Z'))).toEqual(
      new Date('2026-11-25T00:01:00Z'),
    );
    expect(nextQuotaResetAt(new Date('2026-11-24T23:59:59Z'))).toEqual(
      new Date('2026-11-25T00:01:00Z'),
    );
  });

  it('moves to the following day once the reset has passed', () => {
    expect(nextQuotaResetAt(new Date('2026-11-25T00:00:00Z'))).toEqual(
      new Date('2026-11-26T00:01:00Z'),
    );
    expect(nextQuotaResetAt(new Date('2026-12-31T22:00:00Z'))).toEqual(
      new Date('2027-01-01T00:01:00Z'),
    );
  });
});

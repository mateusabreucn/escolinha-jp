import { describe, expect, it } from 'vitest';
import {
  SESSION_REFRESH_INTERVAL_MS,
  SESSION_TTL_MS,
  isSessionUsable,
  newSessionTimes,
  sessionRefresh,
} from './session-expiry.js';

const now = new Date('2026-11-23T12:00:00Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
const days = (count: number) => count * 24 * 60 * 60_000;

describe('session expiry (M3-D2)', () => {
  it('lasts 30 days and refreshes at most once an hour', () => {
    expect(SESSION_TTL_MS).toBe(days(30));
    expect(SESSION_REFRESH_INTERVAL_MS).toBe(60 * 60_000);
  });

  it('starts a new session used now and expiring in 30 days', () => {
    expect(newSessionTimes(now)).toEqual({
      lastUsedAt: now,
      expiresAt: new Date(now.getTime() + days(30)),
    });
  });

  describe('sessionRefresh', () => {
    it('does nothing when the session was used less than an hour ago', () => {
      const session = { lastUsedAt: minutesAgo(59), expiresAt: new Date(now.getTime() + days(1)) };
      expect(sessionRefresh(session, now)).toBeNull();
    });

    it('slides the expiry to 30 days from now after an hour without use', () => {
      const session = { lastUsedAt: minutesAgo(60), expiresAt: new Date(now.getTime() + days(1)) };
      expect(sessionRefresh(session, now)).toEqual({
        lastUsedAt: now,
        expiresAt: new Date(now.getTime() + days(30)),
      });
    });

    it('refreshes a session that has never recorded a use', () => {
      const session = { lastUsedAt: null, expiresAt: new Date(now.getTime() + days(1)) };
      expect(sessionRefresh(session, now)).toEqual(newSessionTimes(now));
    });
  });

  describe('isSessionUsable', () => {
    const future = new Date(now.getTime() + 1000);

    it('accepts an unrevoked session that expires later', () => {
      expect(isSessionUsable({ revokedAt: null, expiresAt: future }, now)).toBe(true);
    });

    it('rejects a revoked session', () => {
      expect(isSessionUsable({ revokedAt: minutesAgo(1), expiresAt: future }, now)).toBe(false);
    });

    it('rejects a session at or past its expiry', () => {
      expect(isSessionUsable({ revokedAt: null, expiresAt: now }, now)).toBe(false);
      expect(isSessionUsable({ revokedAt: null, expiresAt: minutesAgo(1) }, now)).toBe(false);
    });
  });
});

/** Sliding expiry (M3-D2): 30 days from the last use. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** The expiry (and `last_used_at`) is written at most once per hour, not on every request. */
export const SESSION_REFRESH_INTERVAL_MS = 60 * 60 * 1000;

export interface SessionTimes {
  lastUsedAt: Date;
  expiresAt: Date;
}

export function newSessionTimes(now: Date): SessionTimes {
  return { lastUsedAt: now, expiresAt: new Date(now.getTime() + SESSION_TTL_MS) };
}

/** New times to store when the session is due a refresh, or null when it was used within the hour. */
export function sessionRefresh(
  session: { lastUsedAt: Date | null },
  now: Date,
): SessionTimes | null {
  if (
    session.lastUsedAt !== null &&
    now.getTime() - session.lastUsedAt.getTime() < SESSION_REFRESH_INTERVAL_MS
  ) {
    return null;
  }
  return newSessionTimes(now);
}

export function isSessionUsable(
  session: { revokedAt: Date | null; expiresAt: Date },
  now: Date,
): boolean {
  return session.revokedAt === null && session.expiresAt.getTime() > now.getTime();
}

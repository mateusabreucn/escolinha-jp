export type UserTokenType = 'invite' | 'password_reset';

const HOUR_MS = 60 * 60 * 1000;

/** M3-D6: an invite is valid for 7 days, a password reset for 1 hour. */
const LIFETIME_MS: Record<UserTokenType, number> = {
  invite: 7 * 24 * HOUR_MS,
  password_reset: HOUR_MS,
};

export function userTokenExpiresAt(type: UserTokenType, now: Date): Date {
  return new Date(now.getTime() + LIFETIME_MS[type]);
}

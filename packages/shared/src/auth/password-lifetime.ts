/**
 * How long a password lasts and how many past passwords are remembered (DEV-338, Mateus's
 * decision of 2026-12-19). Change them here: the API and the panel read only these names.
 */

/** A password expires this many calendar years after it is set. */
export const PASSWORD_LIFETIME_YEARS = 1;

/** The last passwords a user may not set again, the current one included. */
export const PASSWORD_HISTORY_SIZE = 5;

/** When a password set at `setAt` expires: the same instant, `PASSWORD_LIFETIME_YEARS` later. */
export function passwordExpiresAt(setAt: Date): Date {
  const expiresAt = new Date(setAt.getTime());
  expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + PASSWORD_LIFETIME_YEARS);
  return expiresAt;
}

/** pt-BR text for a refused reuse. It never says which of the remembered passwords matched. */
export const PASSWORD_REUSED_MESSAGE = `A nova senha não pode ser igual a nenhuma das suas últimas ${PASSWORD_HISTORY_SIZE} senhas.`;

/**
 * Whether a password has expired at `now` (DEV-339): from the moment of its expiry date on. No date
 * stored (an invited user, who has no password yet) never counts as expired.
 */
export function isPasswordExpired(expiresAt: Date | null, now: Date): boolean {
  return expiresAt !== null && expiresAt.getTime() <= now.getTime();
}

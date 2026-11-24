import { z } from 'zod';

/**
 * A password someone sets (invite acceptance, reset): 10 to 128 characters, no composition rules
 * (M3-D5). Not trimmed: every character typed is part of the password.
 */
export const newPasswordSchema = z.string().min(10).max(128);

/** M3-D5 forbids a password equal to the login email; case and surrounding spaces don't count. */
export function passwordMatchesEmail(password: string, email: string): boolean {
  return password.trim().toLowerCase() === email.trim().toLowerCase();
}

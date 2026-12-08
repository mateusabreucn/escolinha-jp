/**
 * Athlete CBAt data (M7-D30), shared so the API and the panel's form apply the same rules.
 */

/** The CBAt registration number: digits only, at most this many. */
export const CBAT_NUMBER_MAX_LENGTH = 12;

/**
 * The 15 digits of a SUS card number, accepting the spaces, dots and hyphens it is printed or
 * typed with; null for anything else.
 */
export function parseSusCardNumber(input: string): string | null {
  const digits = input.replace(/[\s.-]/g, '');
  return /^\d{15}$/.test(digits) ? digits : null;
}

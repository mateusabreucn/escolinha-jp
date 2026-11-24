import { z } from 'zod';

/**
 * The rule for a password someone sets (invite acceptance, password reset), shared by the API (the
 * authority) and the panel (a live checklist). Mateus's decision of 2026-11-24, replacing the
 * length part of M3-D5: 8 to 128 characters with at least one uppercase letter, one lowercase
 * letter, one digit and one special character, and not equal to the login email.
 *
 * Unicode-aware, so accented letters count as letters: uppercase is `\p{Lu}`, lowercase `\p{Ll}`,
 * a digit `\p{Nd}`, and a special character anything that is not a letter, a number or whitespace.
 * The password is never trimmed: every character typed is part of it.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export interface PasswordRequirements {
  /** 8 to 128 characters (code points, so an emoji counts once). */
  length: boolean;
  uppercase: boolean;
  lowercase: boolean;
  digit: boolean;
  special: boolean;
}

const UPPERCASE = /\p{Lu}/u;
const LOWERCASE = /\p{Ll}/u;
const DIGIT = /\p{Nd}/u;
const SPECIAL = /[^\p{L}\p{N}\s]/u;

/** One boolean per requirement, for the panel's checklist. Says nothing about the email rule. */
export function passwordRequirements(password: string): PasswordRequirements {
  const length = [...password].length;
  return {
    length: length >= PASSWORD_MIN_LENGTH && length <= PASSWORD_MAX_LENGTH,
    uppercase: UPPERCASE.test(password),
    lowercase: LOWERCASE.test(password),
    digit: DIGIT.test(password),
    special: SPECIAL.test(password),
  };
}

/** The password may not be the login email; case and surrounding spaces don't count. */
export function passwordMatchesEmail(password: string, email: string): boolean {
  return password.trim().toLowerCase() === email.trim().toLowerCase();
}

const LENGTH_TEXT = `de ${PASSWORD_MIN_LENGTH} a ${PASSWORD_MAX_LENGTH} caracteres`;
const CHARACTER_TEXTS: [Exclude<keyof PasswordRequirements, 'length'>, string][] = [
  ['uppercase', 'uma letra maiúscula'],
  ['lowercase', 'uma letra minúscula'],
  ['digit', 'um número'],
  ['special', 'um caractere especial (como ! @ # ?)'],
];

/** "a", "a e b", "a, b e c". */
function joinPtBr(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;
}

/** pt-BR text shown when an email equals the password. */
export const PASSWORD_EQUALS_EMAIL_MESSAGE = 'A senha não pode ser igual ao seu e-mail.';

/**
 * Why the password is refused, as one pt-BR sentence naming every missing requirement (the panel
 * shows it as is), or null when it is acceptable. With `email`, also refuses the login email.
 */
export function passwordProblem(password: string, email?: string): string | null {
  const met = passwordRequirements(password);
  const missing = CHARACTER_TEXTS.filter(([key]) => !met[key]).map(([, text]) => text);
  if (!met.length && missing.length > 0) {
    return `A senha precisa ter ${LENGTH_TEXT} e pelo menos ${joinPtBr(missing)}.`;
  }
  if (!met.length) return `A senha precisa ter ${LENGTH_TEXT}.`;
  if (missing.length > 0) return `A senha precisa ter pelo menos ${joinPtBr(missing)}.`;
  if (email !== undefined && passwordMatchesEmail(password, email)) {
    return PASSWORD_EQUALS_EMAIL_MESSAGE;
  }
  return null;
}

/**
 * The rule as a Zod schema for forms. A refused password has one issue whose message is
 * `passwordProblem`'s sentence. The email rule needs the email, so it is checked separately.
 */
export const newPasswordSchema = z.string().superRefine((password, context) => {
  const problem = passwordProblem(password);
  if (problem !== null) context.addIssue({ code: 'custom', message: problem });
});

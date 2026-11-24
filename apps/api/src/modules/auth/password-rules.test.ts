import { describe, expect, it } from 'vitest';
import { newPasswordSchema, passwordMatchesEmail } from './password-rules.js';

describe('new password rules (M3-D5)', () => {
  it('accepts 10 to 128 characters with no composition rules', () => {
    expect(newPasswordSchema.safeParse('a'.repeat(10)).success).toBe(true);
    expect(newPasswordSchema.safeParse('a'.repeat(128)).success).toBe(true);
    expect(newPasswordSchema.safeParse('só minúsculas e espaços').success).toBe(true);
  });

  it('rejects fewer than 10 characters', () => {
    expect(newPasswordSchema.safeParse('a'.repeat(9)).success).toBe(false);
    expect(newPasswordSchema.safeParse('').success).toBe(false);
  });

  it('rejects more than 128 characters', () => {
    expect(newPasswordSchema.safeParse('a'.repeat(129)).success).toBe(false);
  });

  it('keeps surrounding spaces: they are part of the password', () => {
    expect(newPasswordSchema.parse('  dez chars ')).toBe('  dez chars ');
  });

  it('flags a password equal to the email, ignoring case and surrounding spaces', () => {
    expect(passwordMatchesEmail('ana@example.org', 'ana@example.org')).toBe(true);
    expect(passwordMatchesEmail('ANA@Example.org', 'ana@example.org')).toBe(true);
    expect(passwordMatchesEmail(' ana@example.org ', 'ana@example.org')).toBe(true);
  });

  it('allows a password that only contains the email', () => {
    expect(passwordMatchesEmail('ana@example.org!', 'ana@example.org')).toBe(false);
    expect(passwordMatchesEmail('senha-muito-segura', 'ana@example.org')).toBe(false);
  });
});

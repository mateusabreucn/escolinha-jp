import { describe, expect, it } from 'vitest';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  newPasswordSchema,
  passwordMatchesEmail,
  passwordProblem,
  passwordRequirements,
} from './password-policy.js';

const STRONG = 'Senha-Forte1';

describe('password policy', () => {
  it('allows 8 to 128 characters', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
  });

  describe('passwordRequirements: one boolean per requirement', () => {
    it.each([
      ['7 characters', 'Aa1!aaa', { length: false }],
      ['8 characters', 'Aa1!aaaa', { length: true }],
      ['128 characters', `Aa1!${'a'.repeat(124)}`, { length: true }],
      ['129 characters', `Aa1!${'a'.repeat(125)}`, { length: false }],
      [
        'an empty password',
        '',
        { length: false, uppercase: false, lowercase: false, digit: false, special: false },
      ],
      ['no uppercase letter', 'senha-forte1', { uppercase: false, lowercase: true }],
      ['no lowercase letter', 'SENHA-FORTE1', { uppercase: true, lowercase: false }],
      ['no digit', 'Senha-Forte!', { digit: false }],
      ['no special character', 'SenhaForte12', { special: false }],
      ['only a space as the non-alphanumeric character', 'Senha Forte1', { special: false }],
      ['an accented uppercase letter', 'ÉSENHA-1', { uppercase: true, lowercase: false }],
      ['an accented lowercase letter', 'ÇÃO-ÁGUA-1ç', { lowercase: true }],
      ['accented letters only count as letters, not special', 'Ação1234', { special: false }],
      ['a non-Latin digit', 'Senha-Forte٣', { digit: true }],
      ['a symbol such as ç is a letter, € is special', 'Senhaç€1', { special: true }],
      [
        'every requirement met',
        STRONG,
        { length: true, uppercase: true, lowercase: true, digit: true, special: true },
      ],
    ])('%s', (_label, password, expected) => {
      expect(passwordRequirements(password)).toMatchObject(expected);
    });

    it('returns exactly the five requirements', () => {
      expect(Object.keys(passwordRequirements(STRONG)).sort()).toEqual([
        'digit',
        'length',
        'lowercase',
        'special',
        'uppercase',
      ]);
    });
  });

  describe('passwordProblem: a pt-BR message naming what is missing, or null', () => {
    it('is null for a password that meets every requirement', () => {
      expect(passwordProblem(STRONG)).toBeNull();
    });

    it.each([
      ['Aa1!aaa', 'A senha precisa ter de 8 a 128 caracteres.'],
      [`Aa1!${'a'.repeat(125)}`, 'A senha precisa ter de 8 a 128 caracteres.'],
      ['senha-forte1', 'A senha precisa ter pelo menos uma letra maiúscula.'],
      ['SENHA-FORTE1', 'A senha precisa ter pelo menos uma letra minúscula.'],
      ['Senha-Forte!', 'A senha precisa ter pelo menos um número.'],
      ['SenhaForte12', 'A senha precisa ter pelo menos um caractere especial (como ! @ # ?).'],
      [
        'senhaforte',
        'A senha precisa ter pelo menos uma letra maiúscula, um número e um caractere especial (como ! @ # ?).',
      ],
      [
        'abc',
        'A senha precisa ter de 8 a 128 caracteres e pelo menos uma letra maiúscula, um número e um caractere especial (como ! @ # ?).',
      ],
    ])('%s → %s', (password, message) => {
      expect(passwordProblem(password)).toBe(message);
    });

    it('names the email rule when an email is given and the password equals it', () => {
      expect(passwordProblem('Ana.Lima1@Example.org', 'ana.lima1@example.org')).toBe(
        'A senha não pode ser igual ao seu e-mail.',
      );
      expect(passwordProblem(STRONG, 'ana@example.org')).toBeNull();
    });
  });

  describe('newPasswordSchema', () => {
    it('accepts a password that meets every requirement, unchanged', () => {
      expect(newPasswordSchema.parse(`  ${STRONG} `)).toBe(`  ${STRONG} `);
    });

    it('rejects a weak password with the pt-BR message as the issue', () => {
      const result = newPasswordSchema.safeParse('fraca');
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(passwordProblem('fraca'));
    });

    it('rejects a value that is not a string', () => {
      expect(newPasswordSchema.safeParse(12345678).success).toBe(false);
    });
  });

  describe('passwordMatchesEmail', () => {
    it('flags a password equal to the email, ignoring case and surrounding spaces', () => {
      expect(passwordMatchesEmail('ana@example.org', 'ana@example.org')).toBe(true);
      expect(passwordMatchesEmail('ANA@Example.org', 'ana@example.org')).toBe(true);
      expect(passwordMatchesEmail(' ana@example.org ', 'ana@example.org')).toBe(true);
    });

    it('allows a password that only contains the email', () => {
      expect(passwordMatchesEmail('Ana@example.org!1', 'ana@example.org')).toBe(false);
      expect(passwordMatchesEmail(STRONG, 'ana@example.org')).toBe(false);
    });
  });
});

import { isMinorOn, isValidCpf, passwordProblem } from '@escolinha/shared';
import { describe, expect, it } from 'vitest';
import {
  assertStagingOnly,
  TEST_USER_SPECS,
  TEST_USERS_PASSWORD,
  TestUsersSeedError,
} from './seed-test-users.js';

/** The day the fixed birth dates were chosen against: minors stay minors until 2032. */
const REFERENCE_DAY = '2026-12-21';

describe('assertStagingOnly', () => {
  it('accepts staging', () => {
    expect(() => assertStagingOnly('staging')).not.toThrow();
  });

  it.each([
    ['production', 'production'],
    ['development', 'development'],
    ['test', 'test'],
    ['unset', undefined],
    ['empty', ''],
    ['blank', '   '],
    ['upper case', 'STAGING'],
    ['padded', ' staging '],
  ])('refuses %s', (_label, appEnv) => {
    expect(() => assertStagingOnly(appEnv)).toThrow(TestUsersSeedError);
  });

  it('names the refused value but never the password', () => {
    let message = '';
    try {
      assertStagingOnly('production');
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('production');
    expect(message).not.toContain(TEST_USERS_PASSWORD);
  });
});

describe('the ten test users', () => {
  it('uses a password that satisfies the shared password rule', () => {
    expect(passwordProblem(TEST_USERS_PASSWORD)).toBeNull();
  });

  it('are numbered 1 to 10 with lower-case teste<N>@teste.com addresses', () => {
    expect(TEST_USER_SPECS.map((spec) => spec.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const spec of TEST_USER_SPECS) {
      expect(spec.email).toBe(`teste${spec.number}@teste.com`);
    }
  });

  it('gives the athletes and the guardians a valid, distinct CPF', () => {
    const cpfs = TEST_USER_SPECS.flatMap((spec) => (spec.cpf === null ? [] : [spec.cpf]));
    for (const cpf of cpfs) expect(isValidCpf(cpf)).toBe(true);
    expect(new Set(cpfs).size).toBe(cpfs.length);
    for (const spec of TEST_USER_SPECS) {
      const needsCpf = spec.athlete !== null || spec.guardianOf.length > 0;
      expect(spec.cpf !== null).toBe(needsCpf);
    }
  });

  it('make users 5, 6 and 7 minors and user 8 and 9 adults on the reference day', () => {
    const minorOf = (number: number) => {
      const spec = TEST_USER_SPECS.find((candidate) => candidate.number === number);
      return isMinorOn(spec!.athlete!.birthDate, REFERENCE_DAY);
    };
    expect([5, 6, 7].map(minorOf)).toEqual([true, true, true]);
    expect([8, 9].map(minorOf)).toEqual([false, false]);
  });

  it('only link guardians to athletes that exist among the ten', () => {
    const athleteNumbers = new Set(
      TEST_USER_SPECS.filter((spec) => spec.athlete !== null).map((spec) => spec.number),
    );
    for (const spec of TEST_USER_SPECS) {
      for (const child of spec.guardianOf) {
        expect(athleteNumbers.has(child)).toBe(true);
        expect(child).toBeLessThan(spec.number);
      }
    }
  });
});

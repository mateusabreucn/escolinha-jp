import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password.js';

describe('password hashing (M3-D5)', () => {
  it('hashes with argon2id and a random salt', async () => {
    const first = await hashPassword('correct horse battery');
    const second = await hashPassword('correct horse battery');
    expect(first).toMatch(/^\$argon2id\$/);
    expect(first).not.toBe(second);
    expect(first).not.toContain('correct horse battery');
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const stored = await hashPassword('correct horse battery');
    expect(await verifyPassword(stored, 'correct horse battery')).toBe(true);
    expect(await verifyPassword(stored, 'wrong horse battery')).toBe(false);
  });

  it('answers false for a user with no password, after running one hash', async () => {
    await verifyPassword(null, 'warm up the dummy hash');
    const startedAt = performance.now();
    expect(await verifyPassword(null, 'anything at all')).toBe(false);
    // A real argon2id verification takes milliseconds; an early return takes microseconds.
    expect(performance.now() - startedAt).toBeGreaterThan(1);
  });
});

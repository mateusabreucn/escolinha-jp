import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { generateSessionToken, hashSessionToken } from './session-token.js';

describe('session tokens (M3-D2)', () => {
  it('generates 32 random bytes as base64url', () => {
    const token = generateSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
  });

  it('never repeats a token', () => {
    const tokens = new Set(Array.from({ length: 1000 }, generateSessionToken));
    expect(tokens.size).toBe(1000);
  });

  it('stores the SHA-256 hex digest, never the token itself', () => {
    const token = generateSessionToken();
    const hashed = hashSessionToken(token);
    expect(hashed).toBe(createHash('sha256').update(token).digest('hex'));
    expect(hashed).toMatch(/^[0-9a-f]{64}$/);
    expect(hashed).not.toContain(token);
  });

  it('hashes the same token to the same digest', () => {
    expect(hashSessionToken('abc')).toBe(hashSessionToken('abc'));
    expect(hashSessionToken('abc')).not.toBe(hashSessionToken('abd'));
  });
});

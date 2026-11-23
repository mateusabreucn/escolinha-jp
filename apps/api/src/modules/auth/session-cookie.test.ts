import { describe, expect, it } from 'vitest';
import { sessionCookieName, sessionCookieOptions } from './session-cookie.js';

describe('session cookie (M3-D3)', () => {
  it.each([
    ['staging', '__Host-jp_session'],
    ['production', '__Host-jp_session'],
    ['development', 'jp_session'],
    ['test', 'jp_session'],
  ] as const)('is named %s → %s', (appEnv, name) => {
    expect(sessionCookieName(appEnv)).toBe(name);
  });

  it('is httpOnly, Secure, SameSite=Strict, Path=/ and has no Domain', () => {
    const expires = new Date('2026-12-23T12:00:00Z');
    expect(sessionCookieOptions(expires)).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/',
      expires,
    });
  });
});

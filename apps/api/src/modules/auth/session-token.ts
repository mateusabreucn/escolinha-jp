import { createHash, randomBytes } from 'node:crypto';

/** 32 random bytes, base64url. Travels only in the session cookie (M3-D2). */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 hex digest: the only form of the token the database holds (M3-D2). */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

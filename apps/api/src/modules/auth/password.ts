import { randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';

// argon2id with the library defaults (19 MiB, 2 passes, 1 lane), per M3-D5.

/** Hashes a password for `users.password_hash`. Length rules are checked by the caller's schema. */
export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

let dummyHash: Promise<string> | undefined;

/**
 * Checks a password against the stored hash. With no stored hash (unknown email, invited user)
 * it still verifies against a throwaway hash and answers false, so response time doesn't reveal
 * whether an account exists (M3-D5).
 */
export async function verifyPassword(
  storedHash: string | null | undefined,
  password: string,
): Promise<boolean> {
  if (storedHash) return verify(storedHash, password);
  dummyHash ??= hash(randomBytes(32).toString('base64url'));
  await verify(await dummyHash, password);
  return false;
}

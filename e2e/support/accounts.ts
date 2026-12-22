import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

export const panel = 'http://localhost:4173';

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgres://escolinha:escolinha@localhost:54329/escolinha';

// The first admin comes from the seed (BOOTSTRAP_ADMIN_EMAIL); global setup accepts its invite.
export const adminEmail = process.env.BOOTSTRAP_ADMIN_EMAIL ?? 'admin-e2e@example.org';
export const adminPassword = 'Admin-Admin-1';

/** The admin's session, saved by global setup so tests reuse it instead of logging in again. */
export const adminStatePath = fileURLToPath(new URL('../.auth/admin.json', import.meta.url));

/** The raw invite token sits in `email_outbox.payload` because the e2e API uses the `log` driver. */
export async function inviteToken(email: string): Promise<string | null> {
  const sql = postgres(databaseUrl, { max: 1 });
  try {
    const rows = await sql<{ token: string | null }[]>`
      select payload->>'token' as token from email_outbox
      where to_email = ${email} and template = 'invite'
      order by created_at desc limit 1`;
    return rows[0]?.token ?? null;
  } finally {
    await sql.end();
  }
}

/**
 * Puts the user's password expiry date in the past. No route does this (a password expires a year
 * after it is set), so it is the one row the tests write behind the API's back.
 */
export async function expirePassword(email: string): Promise<void> {
  const sql = postgres(databaseUrl, { max: 1 });
  try {
    const updated = await sql`
      update users set password_expires_at = now() - interval '1 day' where email = ${email}`;
    if (updated.count !== 1) throw new Error(`No user to expire the password of: ${email}.`);
  } finally {
    await sql.end();
  }
}

/** A valid CPF (both check digits) from nine random digits, so every run registers new people. */
export function randomCpf(): string {
  const digits = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  // Nine equal digits give an all-equal CPF, which the validator refuses.
  if (digits.every((digit) => digit === digits[0])) digits[8] = ((digits[8] ?? 0) + 1) % 10;
  for (const length of [9, 10]) {
    const sum = digits
      .slice(0, length)
      .reduce((total, digit, index) => total + digit * (length + 1 - index), 0);
    digits.push(((sum * 10) % 11) % 10);
  }
  return digits.join('');
}

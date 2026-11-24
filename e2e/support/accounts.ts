import postgres from 'postgres';

export const panel = 'http://localhost:4173';

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgres://escolinha:escolinha@localhost:54329/escolinha';

// The first admin comes from the seed (BOOTSTRAP_ADMIN_EMAIL); global setup accepts its invite.
export const adminEmail = process.env.BOOTSTRAP_ADMIN_EMAIL ?? 'admin-e2e@example.org';
export const adminPassword = 'Admin-Admin-1';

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

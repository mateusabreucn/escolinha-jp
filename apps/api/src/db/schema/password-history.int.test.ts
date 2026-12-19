import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbConnection } from '../client.js';
import { runMigrations } from '../migrate.js';

// DEV-338: `users.password_expires_at` and `password_history` arrive on a database that already
// has users. Nobody may be locked out on deploy: every stored password gets one year from the
// migration and becomes the first row of its user's history.

const drizzleFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url));
/** Journal entries that existed before the password history migration (0000..0015). */
const BEFORE_PASSWORD_HISTORY = 16;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type Query = ReturnType<typeof sql>;

describe('password history migration on a database with users', () => {
  let container: StartedPostgreSqlContainer;
  let connection: DbConnection;
  const run = (query: Query) => connection.db.execute(query);
  let counter = 0;
  const users = { active: '', invited: '', inactive: '' };

  const newUser = async (hash: string | null, status: string): Promise<string> => {
    const [person] = await run(
      sql`insert into people (full_name) values (${`Person ${++counter}`}) returning id`,
    );
    const [user] = await run(
      sql`insert into users (person_id, email, password_hash, status)
          values (${String(person!.id)}, ${`user${++counter}@example.com`}, ${hash},
                  ${status}::user_status) returning id`,
    );
    return String(user!.id);
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    const url = container.getConnectionUri();
    const workDir = await mkdtemp(join(tmpdir(), 'pre-password-history-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, BEFORE_PASSWORD_HISTORY);
    await writeFile(journalPath, JSON.stringify(journal));
    connection = createDb(url);
    await migrate(connection.db, { migrationsFolder: workDir });
    await rm(workDir, { recursive: true, force: true });

    users.active = await newUser('$argon2id$v=19$m=19456,t=2,p=1$active', 'active');
    users.invited = await newUser(null, 'invited');
    users.inactive = await newUser('$argon2id$v=19$m=19456,t=2,p=1$inactive', 'inactive');

    await runMigrations(url);
  }, 120_000);

  afterAll(async () => {
    await connection.close();
    await container.stop();
  });

  const expiryOf = async (userId: string) => {
    const [row] = await run(sql`select password_expires_at from users where id = ${userId}`);
    return row!.password_expires_at as string | Date | null;
  };
  const historyOf = (userId: string) =>
    run(sql`select password_hash from password_history where user_id = ${userId}`);

  it('gives a user with a password one year from the migration', async () => {
    const expiry = await expiryOf(users.active);
    expect(expiry).not.toBeNull();
    const msFromNow = new Date(expiry!).getTime() - Date.now();
    expect(msFromNow).toBeGreaterThan(YEAR_MS - DAY_MS);
    expect(msFromNow).toBeLessThan(YEAR_MS + 2 * DAY_MS);
  });

  it('gives an inactive user with a password the same year, so reactivation is not a lockout', async () => {
    expect(await expiryOf(users.inactive)).not.toBeNull();
  });

  it('leaves an invited user without a password with no expiry', async () => {
    expect(await expiryOf(users.invited)).toBeNull();
  });

  it('records the stored password as the first history row, and nothing for a user without one', async () => {
    const active = await historyOf(users.active);
    expect(active.map((row) => row.password_hash)).toEqual([
      '$argon2id$v=19$m=19456,t=2,p=1$active',
    ]);
    expect(await historyOf(users.invited)).toHaveLength(0);
  });
});

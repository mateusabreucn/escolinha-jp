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

// DEV-351: the chat tables arrive on a database that already has people, trainings and answers.

const drizzleFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url));
/** Journal entries that existed before the chat migration (0000..0016). */
const BEFORE_CHAT = 17;

type Query = ReturnType<typeof sql>;

describe('chat migration on a database with data', () => {
  let container: StartedPostgreSqlContainer;
  let connection: DbConnection;
  const run = (query: Query) => connection.db.execute(query);
  const id = async (query: Query): Promise<string> => String((await run(query))[0]!.id);
  let user = '';
  let athlete = '';

  /** The driver error behind a rejected statement: the constraint that fired. */
  async function violated(query: Query): Promise<string | undefined> {
    try {
      await run(query);
    } catch (error) {
      return (error as { cause?: { constraint_name?: string } }).cause?.constraint_name;
    }
    throw new Error('expected the statement to be rejected');
  }

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    const url = container.getConnectionUri();
    const workDir = await mkdtemp(join(tmpdir(), 'pre-chat-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, BEFORE_CHAT);
    await writeFile(journalPath, JSON.stringify(journal));
    connection = createDb(url);
    await migrate(connection.db, { migrationsFolder: workDir });
    await rm(workDir, { recursive: true });

    const person = await id(sql`insert into people (full_name) values ('Pessoa') returning id`);
    user = await id(
      sql`insert into users (person_id, email) values (${person}, 'u@example.org') returning id`,
    );
    athlete = await id(
      sql`insert into athletes (person_id, registration_number, enrolled_at)
          values (${person}, nextval('athlete_registration_seq'), '2026-01-01') returning id`,
    );
    const coach = await id(sql`insert into coaches (user_id) values (${user}) returning id`);
    const training = await id(
      sql`insert into trainings (coach_id, title, mode)
          values (${coach}, 'Treino', 'prescribed') returning id`,
    );
    const assignment = await id(
      sql`insert into training_assignments (training_id, athlete_id, date)
          values (${training}, ${athlete}, '2026-11-02') returning id`,
    );
    await run(
      sql`insert into training_feedbacks (assignment_id, athlete_id, completed)
          values (${assignment}, ${athlete}, true)`,
    );
    await runMigrations(url);
  }, 180_000);

  afterAll(async () => {
    await connection.close();
    await container.stop();
  });

  const insert = (values: { clientId: string; body?: string; deleted?: boolean }) =>
    sql`insert into chat_messages (athlete_id, author_user_id, client_id, body, deleted_at, deleted_by)
        values (${athlete}, ${user}, ${values.clientId}, ${values.body ?? 'Oi'},
                ${values.deleted ? sql`now()` : null}, ${values.deleted ? user : null})`;

  it('keeps the existing rows and starts with no message and no marker', async () => {
    const [counts] = await run(sql`
      select (select count(*) from training_feedbacks)::int as answers,
             (select count(*) from chat_messages)::int as messages,
             (select count(*) from chat_reads)::int as reads`);
    expect(counts).toEqual({ answers: 1, messages: 0, reads: 0 });
  });

  it('stores one message per athlete, author and client id', async () => {
    const clientId = '11111111-1111-4111-8111-111111111111';
    await run(insert({ clientId }));
    expect(await violated(insert({ clientId }))).toBe('chat_messages_client_unique');
  });

  it('refuses a body over 2000 characters', async () => {
    const clientId = '22222222-2222-4222-8222-222222222222';
    expect(await violated(insert({ clientId, body: 'a'.repeat(2001) }))).toBe(
      'chat_messages_body_length',
    );
  });

  it('keeps a body exactly while the message is not deleted', async () => {
    const clientId = '33333333-3333-4333-8333-333333333333';
    expect(await violated(insert({ clientId, body: '' }))).toBe('chat_messages_deleted_blank');
    expect(await violated(insert({ clientId, body: 'Oi', deleted: true }))).toBe(
      'chat_messages_deleted_blank',
    );
    await run(insert({ clientId, body: '', deleted: true }));
  });

  it('indexes the timeline and the unread count', async () => {
    const rows = await run(sql`
      select indexname, indexdef from pg_indexes
      where indexname in ('chat_messages_athlete_created_idx', 'training_feedbacks_athlete_created_idx')
      order by indexname`);
    expect(rows.map((row) => String(row.indexdef).replace(/^.*USING btree /, ''))).toEqual([
      '(athlete_id, created_at, id)',
      '(athlete_id, created_at, id)',
    ]);
  });
});

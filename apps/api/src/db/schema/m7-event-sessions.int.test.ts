import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createDb, type DbConnection } from '../client.js';
import { runMigrations } from '../migrate.js';

const drizzleFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url));
/** Journal entries that existed before the S4 event sessions migration. */
const BEFORE_S4 = 9;
const UNKNOWN = '99999999-9999-4999-8999-999999999999';
const DAY = '2026-12-12';
const NEXT_DAY = '2026-12-13';

type Query = ReturnType<typeof sql>;

/** The driver error behind a rejected statement: SQLSTATE and the constraint that fired. */
async function violation(
  promise: PromiseLike<unknown>,
): Promise<{ code: string | undefined; constraint: string | undefined }> {
  try {
    await promise;
  } catch (error) {
    const cause = (error as { cause?: { code?: string; constraint_name?: string } }).cause;
    return { code: cause?.code, constraint: cause?.constraint_name };
  }
  throw new Error('expected the statement to be rejected');
}

const builders = (connection: DbConnection) => {
  const run = (query: Query) => connection.db.execute(query);
  const id = async (query: Query): Promise<string> => String((await run(query))[0]!.id);
  let counter = 0;

  const newPerson = () =>
    id(sql`insert into people (full_name) values (${`Person ${++counter}`}) returning id`);
  const newUser = async () =>
    id(
      sql`insert into users (person_id, email)
          values (${await newPerson()}, ${`user${++counter}@example.com`}) returning id`,
    );
  const newAthlete = async () => {
    const person = await newPerson();
    return id(
      sql`insert into athletes (person_id, registration_number, enrolled_at)
          values (${person}, nextval('athlete_registration_seq'), '2026-01-01') returning id`,
    );
  };
  const newAssignment = async () => {
    const coach = await id(
      sql`insert into coaches (user_id) values (${await newUser()}) returning id`,
    );
    const training = await id(
      sql`insert into trainings (coach_id, title, mode)
          values (${coach}, 'Tiros', 'prescribed') returning id`,
    );
    return id(
      sql`insert into training_assignments (training_id, athlete_id, date)
          values (${training}, ${await newAthlete()}, ${DAY}) returning id`,
    );
  };
  const newEvent = async () =>
    id(
      sql`insert into events (title, type, starts_at, ends_at, created_by)
          values ('Festival', 'social', '2026-12-12T11:00:00Z', '2026-12-13T13:00:00Z',
                  ${await newUser()})
          returning id`,
    );

  return { run, id, newUser, newAthlete, newAssignment, newEvent };
};

describe('S4 event sessions migration on a database with attendance sessions', () => {
  let container: StartedPostgreSqlContainer;
  let url: string;
  let workDir: string;
  let assignmentId: string;
  let sessionId: string;
  let athleteId: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    url = container.getConnectionUri();
    workDir = await mkdtemp(join(tmpdir(), 'pre-s4-migrations-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, BEFORE_S4);
    await writeFile(journalPath, JSON.stringify(journal));
    const connection = createDb(url);
    try {
      await migrate(connection.db, { migrationsFolder: workDir });
      const { run, id, newUser, newAthlete, newAssignment } = builders(connection);
      assignmentId = await newAssignment();
      athleteId = await newAthlete();
      sessionId = await id(
        sql`insert into attendance_sessions (assignment_id, date, opened_by)
            values (${assignmentId}, ${DAY}, ${await newUser()}) returning id`,
      );
      await run(
        sql`insert into attendance_records (session_id, athlete_id)
            values (${sessionId}, ${athleteId})`,
      );
    } finally {
      await connection.close();
    }
  }, 120_000);

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
    await container.stop();
  });

  it('keeps every existing session on its assignment, with no event', async () => {
    await runMigrations(url);
    const connection = createDb(url);
    try {
      const sessions = await connection.db.execute(
        sql`select id, assignment_id, event_id, date::text as date from attendance_sessions`,
      );
      expect([...sessions]).toEqual([
        { id: sessionId, assignment_id: assignmentId, event_id: null, date: DAY },
      ]);
      const records = await connection.db.execute(
        sql`select session_id, athlete_id from attendance_records`,
      );
      expect([...records]).toEqual([{ session_id: sessionId, athlete_id: athleteId }]);
    } finally {
      await connection.close();
    }
  });
});

describe('S4 event sessions schema', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  let build: ReturnType<typeof builders>;

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
    build = builders(connection);
  });
  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  const open = async (source: { assignment?: string; event?: string }, date = DAY) =>
    build.run(
      sql`insert into attendance_sessions (assignment_id, event_id, date, opened_by)
          values (${source.assignment ?? null}, ${source.event ?? null}, ${date},
                  ${await build.newUser()})`,
    );

  it('takes a session of an event day, with no assignment', async () => {
    await open({ event: await build.newEvent() });
  });

  it('refuses a session with no source', async () => {
    expect(await violation(open({}))).toEqual({
      code: '23514',
      constraint: 'attendance_sessions_one_source',
    });
  });

  it('refuses a session with two sources', async () => {
    const both = { assignment: await build.newAssignment(), event: await build.newEvent() };
    expect(await violation(open(both))).toEqual({
      code: '23514',
      constraint: 'attendance_sessions_one_source',
    });
  });

  it('keeps at most one session per event day', async () => {
    const event = await build.newEvent();
    await open({ event });
    expect(await violation(open({ event }))).toEqual({
      code: '23505',
      constraint: 'attendance_sessions_event_date_unique',
    });
    await open({ event }, NEXT_DAY);
    await open({ event: await build.newEvent() });
  });

  it('keeps at most one session per assignment and many training sessions on one day', async () => {
    const assignment = await build.newAssignment();
    await open({ assignment });
    expect(await violation(open({ assignment }))).toEqual({
      code: '23505',
      constraint: 'attendance_sessions_assignment_id_unique',
    });
    await open({ assignment: await build.newAssignment() });
  });

  it('requires an existing event and refuses to delete one that has a session', async () => {
    expect((await violation(open({ event: UNKNOWN }))).code).toBe('23503');
    const event = await build.newEvent();
    await open({ event });
    expect((await violation(build.run(sql`delete from events where id = ${event}`))).code).toBe(
      '23503',
    );
  });
});

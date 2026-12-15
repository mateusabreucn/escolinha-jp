import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { runMigrations } from '../migrate.js';
import { createDb, type DbConnection } from '../client.js';

const drizzleFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url));
const M5_TABLES = [
  'coaches',
  'groups',
  'group_recommended_modalities',
  'group_members',
  'group_coaches',
  'trainings',
  'training_blocks',
  'training_items',
  'training_assignments',
  'training_assignment_exclusions',
  'training_feedbacks',
  'training_item_results',
  'training_feedback_comments',
  'training_views',
  'feedback_comment_reads',
];

/** Postgres errors surface wrapped by drizzle; the driver error is in `cause`. */
async function rejection(promise: PromiseLike<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const cause = (error as { cause?: { message?: string; code?: string } }).cause;
    return `${cause?.code ?? ''} ${cause?.message ?? (error as Error).message}`;
  }
  throw new Error('expected the statement to be rejected');
}

describe('M5 migration on top of M4 data', () => {
  let container: StartedPostgreSqlContainer;
  let url: string;
  let workDir: string;
  const COACH_USER = '00000000-0000-4000-8000-0000000000c1';
  const ADMIN_USER = '00000000-0000-4000-8000-0000000000a1';
  const BOTH_USER = '00000000-0000-4000-8000-0000000000b1';

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    url = container.getConnectionUri();
    // Apply only the migrations up to M4 (the first three journal entries).
    workDir = await mkdtemp(join(tmpdir(), 'm4-migrations-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, 3);
    await writeFile(journalPath, JSON.stringify(journal));
    const connection = createDb(url);
    try {
      await migrate(connection.db, { migrationsFolder: workDir });
      for (const [user, name, email] of [
        [COACH_USER, 'Coach Only', 'coach@example.com'],
        [ADMIN_USER, 'Admin Only', 'admin@example.com'],
        [BOTH_USER, 'Management and Coach', 'both@example.com'],
      ] as const) {
        const person = crypto.randomUUID();
        await connection.db.execute(
          sql`insert into people (id, full_name) values (${person}, ${name})`,
        );
        await connection.db.execute(
          sql`insert into users (id, person_id, email) values (${user}, ${person}, ${email})`,
        );
      }
      await connection.db.execute(
        sql`insert into user_roles (user_id, role) values
            (${COACH_USER}, 'coach'), (${ADMIN_USER}, 'admin'),
            (${BOTH_USER}, 'management'), (${BOTH_USER}, 'coach')`,
      );
      const athletePerson = crypto.randomUUID();
      await connection.db.execute(
        sql`insert into people (id, full_name) values (${athletePerson}, 'Athlete M4')`,
      );
      await connection.db.execute(
        sql`insert into athletes (person_id, registration_number, enrolled_at)
            values (${athletePerson}, 1, '2026-01-01')`,
      );
    } finally {
      await connection.close();
    }
  }, 120_000);

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
    await container.stop();
  });

  it('applies on a database with M4 data, keeping it, and backfills one coach row per coach user', async () => {
    await runMigrations(url);
    const connection = createDb(url);
    try {
      const athletes = await connection.db.execute(sql`select count(*)::int as n from athletes`);
      expect(athletes[0]).toMatchObject({ n: 1 });
      const tables = await connection.db.execute(
        sql`select table_name from information_schema.tables where table_schema = 'public'`,
      );
      const names = tables.map((row) => row.table_name);
      for (const table of M5_TABLES) expect(names).toContain(table);
      const coaches = await connection.db.execute(
        sql`select user_id, cref, bio from coaches order by user_id`,
      );
      expect(coaches.map((row) => row.user_id)).toEqual([BOTH_USER, COACH_USER]);
      expect(coaches[0]).toMatchObject({ cref: null, bio: null });
    } finally {
      await connection.close();
    }
  });
});

describe('comment edit mark migration on top of write-once comments (DEV-173)', () => {
  let container: StartedPostgreSqlContainer;
  let url: string;
  let workDir: string;
  let commentId: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    url = container.getConnectionUri();
    // Apply only the migrations up to the M5 schema (the first four journal entries).
    workDir = await mkdtemp(join(tmpdir(), 'm5-migrations-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, 4);
    await writeFile(journalPath, JSON.stringify(journal));
    const connection = createDb(url);
    try {
      await migrate(connection.db, { migrationsFolder: workDir });
      const id = async (query: ReturnType<typeof sql>): Promise<string> =>
        String((await connection.db.execute(query))[0]!.id);
      const person = await id(sql`insert into people (full_name) values ('Coach') returning id`);
      const user = await id(
        sql`insert into users (person_id, email) values (${person}, 'coach@example.com')
            returning id`,
      );
      const coach = await id(sql`insert into coaches (user_id) values (${user}) returning id`);
      const athletePerson = await id(
        sql`insert into people (full_name) values ('Athlete') returning id`,
      );
      const athlete = await id(
        sql`insert into athletes (person_id, registration_number, enrolled_at)
            values (${athletePerson}, 1, '2026-01-01') returning id`,
      );
      const training = await id(
        sql`insert into trainings (coach_id, title, mode)
            values (${coach}, 'Training', 'prescribed') returning id`,
      );
      const assignment = await id(
        sql`insert into training_assignments (training_id, athlete_id, date)
            values (${training}, ${athlete}, '2026-12-07') returning id`,
      );
      const feedback = await id(
        sql`insert into training_feedbacks (assignment_id, athlete_id, completed)
            values (${assignment}, ${athlete}, true) returning id`,
      );
      commentId = await id(
        sql`insert into training_feedback_comments (feedback_id, author_user_id, body)
            values (${feedback}, ${user}, 'Written before the edit mark') returning id`,
      );
    } finally {
      await connection.close();
    }
  }, 120_000);

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
    await container.stop();
  });

  it('adds a nullable timestamptz edited_at and leaves existing comments unmarked', async () => {
    await runMigrations(url);
    const connection = createDb(url);
    try {
      const columns = await connection.db.execute(
        sql`select data_type, is_nullable, column_default from information_schema.columns
            where table_schema = 'public' and table_name = 'training_feedback_comments'
              and column_name = 'edited_at'`,
      );
      expect([...columns]).toEqual([
        { data_type: 'timestamp with time zone', is_nullable: 'YES', column_default: null },
      ]);
      const comments = await connection.db.execute(
        sql`select body, edited_at from training_feedback_comments where id = ${commentId}`,
      );
      expect([...comments]).toEqual([{ body: 'Written before the edit mark', edited_at: null }]);
    } finally {
      await connection.close();
    }
  });
});

describe('M5 schema', () => {
  let database: TestDatabase;
  let connection: DbConnection;

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
  });
  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  const run = (query: ReturnType<typeof sql>) => connection.db.execute(query);
  const id = async (query: ReturnType<typeof sql>): Promise<string> =>
    String((await run(query))[0]!.id);
  const UNKNOWN = '99999999-9999-4999-8999-999999999999';
  let counter = 0;

  const newPerson = () =>
    id(sql`insert into people (full_name) values (${`Person ${++counter}`}) returning id`);
  const newUser = async () =>
    id(
      sql`insert into users (person_id, email)
          values (${await newPerson()}, ${`user${++counter}@example.com`}) returning id`,
    );
  const newCoach = async () =>
    id(sql`insert into coaches (user_id) values (${await newUser()}) returning id`);
  const newAthlete = async () => {
    const person = await newPerson();
    const registration = Number(
      (await run(sql`select nextval('athlete_registration_seq') as n`))[0]!.n,
    );
    return id(
      sql`insert into athletes (person_id, registration_number, enrolled_at)
          values (${person}, ${registration}, '2026-01-01') returning id`,
    );
  };
  const newGroup = () =>
    id(sql`insert into groups (name) values (${`Group ${++counter}`}) returning id`);
  const newTraining = async () =>
    id(
      sql`insert into trainings (coach_id, title, mode)
          values (${await newCoach()}, ${`Training ${++counter}`}, 'prescribed')
          returning id`,
    );
  const newBlock = async (training: string, position = 1) =>
    id(
      sql`insert into training_blocks (training_id, kind, position)
          values (${training}, 'main', ${position}) returning id`,
    );
  const newAssignmentForGroup = async () =>
    id(
      sql`insert into training_assignments (training_id, group_id, date)
          values (${await newTraining()}, ${await newGroup()}, '2026-12-07') returning id`,
    );
  const newFeedback = async (assignment?: string) =>
    id(
      sql`insert into training_feedbacks (assignment_id, athlete_id, completed)
          values (${assignment ?? (await newAssignmentForGroup())}, ${await newAthlete()}, true)
          returning id`,
    );
  const indexDefinitions = async (table: string) =>
    (await run(sql`select indexdef from pg_indexes where tablename = ${table}`)).map((row) =>
      String(row.indexdef),
    );

  it('creates every M5 table, with no coach rows on an empty database', async () => {
    const tables = await run(
      sql`select table_name from information_schema.tables where table_schema = 'public'`,
    );
    const names = tables.map((row) => row.table_name);
    for (const table of M5_TABLES) expect(names).toContain(table);
    const coaches = await run(sql`select count(*)::int as n from coaches`);
    expect(coaches[0]).toMatchObject({ n: 0 });
  });

  it('creates the M5 enums with the agreed values and reuses measurement', async () => {
    const labels = async (name: string) =>
      (
        await run(
          sql`select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
              where t.typname = ${name} order by e.enumsortorder`,
        )
      ).map((row) => row.enumlabel);
    expect(await labels('group_coach_role')).toEqual(['lead', 'assistant']);
    expect(await labels('training_mode')).toEqual(['prescribed', 'pdf']);
    expect(await labels('block_kind')).toEqual(['warmup', 'drills', 'main', 'cooldown']);
    expect(await labels('mood')).toEqual(['exhausted', 'ok', 'good', 'great']);
    expect(await labels('measurement')).toEqual(['time', 'distance', 'height', 'points']);
    const count = await run(
      sql`select count(*)::int as n from pg_type where typname = 'measurement'`,
    );
    expect(count[0]).toMatchObject({ n: 1 });
  });

  it('adds training_pdf to file_kind after the existing values', async () => {
    const rows = await run(
      sql`select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
          where t.typname = 'file_kind' order by e.enumsortorder`,
    );
    expect(rows.map((row) => row.enumlabel)).toEqual([
      'enrollment_document',
      'athlete_document',
      'athlete_photo',
      'site_image',
      'training_pdf',
      // Added by the M6 migration.
      'attendance_justification',
      // Added by the M7 events migration (M7-D11).
      'event_authorization_template',
      'travel_authorization',
      // Added by the M8 feed migration (M8-D6).
      'post_image',
    ]);
  });

  it('allows one coach row per user and rejects a second', async () => {
    const user = await newUser();
    await run(sql`insert into coaches (user_id) values (${user})`);
    expect(await rejection(run(sql`insert into coaches (user_id) values (${user})`))).toContain(
      '23505',
    );
  });

  it('rejects a second open membership but allows a closed one plus an open one', async () => {
    const group = await newGroup();
    const athlete = await newAthlete();
    await run(
      sql`insert into group_members (group_id, athlete_id, joined_at, left_at)
          values (${group}, ${athlete}, '2026-01-01', '2026-03-01')`,
    );
    await run(
      sql`insert into group_members (group_id, athlete_id, joined_at)
          values (${group}, ${athlete}, '2026-04-01')`,
    );
    const message = await rejection(
      run(
        sql`insert into group_members (group_id, athlete_id, joined_at)
            values (${group}, ${athlete}, '2026-05-01')`,
      ),
    );
    expect(message).toContain('23505');
    // The same athlete may be an open member of another group.
    await run(
      sql`insert into group_members (group_id, athlete_id, joined_at)
          values (${await newGroup()}, ${athlete}, '2026-05-01')`,
    );
  });

  it('rejects a membership that leaves on or before the day it joined', async () => {
    const group = await newGroup();
    const athlete = await newAthlete();
    const insert = (left: string) =>
      run(
        sql`insert into group_members (group_id, athlete_id, joined_at, left_at)
            values (${group}, ${athlete}, '2026-06-10', ${left})`,
      );
    expect(await rejection(insert('2026-06-10'))).toContain('23514');
    expect(await rejection(insert('2026-06-09'))).toContain('23514');
    await insert('2026-06-11');
  });

  it('indexes open memberships by athlete', async () => {
    const open = (await indexDefinitions('group_members')).filter((d) =>
      d.includes('(athlete_id)'),
    );
    expect(open).toHaveLength(1);
    expect(open[0]).toContain('left_at IS NULL');
  });

  it('keeps one row per (group, coach) and per (group, modality)', async () => {
    const group = await newGroup();
    const coach = await newCoach();
    await run(sql`insert into group_coaches (group_id, coach_id) values (${group}, ${coach})`);
    expect(
      await rejection(
        run(
          sql`insert into group_coaches (group_id, coach_id, role)
              values (${group}, ${coach}, 'assistant')`,
        ),
      ),
    ).toContain('23505');
    const role = await run(
      sql`select role from group_coaches where group_id = ${group} and coach_id = ${coach}`,
    );
    expect(role[0]).toMatchObject({ role: 'lead' });
    const modality = await id(
      sql`insert into modalities (name) values (${`Modality ${++counter}`}) returning id`,
    );
    await run(
      sql`insert into group_recommended_modalities (group_id, modality_id)
          values (${group}, ${modality})`,
    );
    expect(
      await rejection(
        run(
          sql`insert into group_recommended_modalities (group_id, modality_id)
              values (${group}, ${modality})`,
        ),
      ),
    ).toContain('23505');
  });

  it('defaults a group to active', async () => {
    const group = await newGroup();
    const rows = await run(sql`select active from groups where id = ${group}`);
    expect(rows[0]).toMatchObject({ active: true });
  });

  it('rejects an assignment with both or neither of group and athlete', async () => {
    const training = await newTraining();
    const group = await newGroup();
    const athlete = await newAthlete();
    expect(
      await rejection(
        run(
          sql`insert into training_assignments (training_id, group_id, athlete_id, date)
              values (${training}, ${group}, ${athlete}, '2026-12-07')`,
        ),
      ),
    ).toContain('23514');
    expect(
      await rejection(
        run(
          sql`insert into training_assignments (training_id, date)
              values (${training}, '2026-12-07')`,
        ),
      ),
    ).toContain('23514');
    await run(
      sql`insert into training_assignments (training_id, group_id, date)
          values (${training}, ${group}, '2026-12-07')`,
    );
    await run(
      sql`insert into training_assignments (training_id, athlete_id, date)
          values (${training}, ${athlete}, '2026-12-07')`,
    );
  });

  it('rejects an assignment whose end time is not after its start time', async () => {
    const training = await newTraining();
    const group = await newGroup();
    const insert = (start: string | null, end: string | null) =>
      run(
        sql`insert into training_assignments (training_id, group_id, date, start_time, end_time)
            values (${training}, ${group}, '2026-12-07', ${start}, ${end})`,
      );
    expect(await rejection(insert('18:00', '18:00'))).toContain('23514');
    expect(await rejection(insert('18:00', '17:00'))).toContain('23514');
    await insert('18:00', '19:30');
    await insert('18:00', null);
    await insert(null, '19:30');
    await insert(null, null);
  });

  it('indexes assignments by date', async () => {
    const definitions = await indexDefinitions('training_assignments');
    expect(definitions.some((d) => d.includes('(date)'))).toBe(true);
  });

  it('rejects an assignment pointing at an unknown training, group, athlete or location', async () => {
    const training = await newTraining();
    const insertGroup = (t: string, g: string) =>
      run(
        sql`insert into training_assignments (training_id, group_id, date)
            values (${t}, ${g}, '2026-12-07')`,
      );
    expect(await rejection(insertGroup(UNKNOWN, await newGroup()))).toContain('23503');
    expect(await rejection(insertGroup(training, UNKNOWN))).toContain('23503');
    expect(
      await rejection(
        run(
          sql`insert into training_assignments (training_id, athlete_id, date)
              values (${training}, ${UNKNOWN}, '2026-12-07')`,
        ),
      ),
    ).toContain('23503');
    expect(
      await rejection(
        run(
          sql`insert into training_assignments (training_id, group_id, date, location_id)
              values (${training}, ${await newGroup()}, '2026-12-07', ${UNKNOWN})`,
        ),
      ),
    ).toContain('23503');
  });

  it('keeps block positions unique per training and item positions unique per block', async () => {
    const training = await newTraining();
    const other = await newTraining();
    const block = await newBlock(training, 1);
    expect(await rejection(newBlock(training, 1))).toContain('23505');
    await newBlock(training, 2);
    await newBlock(other, 1);
    await run(
      sql`insert into training_items (block_id, position, exercise) values (${block}, 1, 'Skips')`,
    );
    expect(
      await rejection(
        run(
          sql`insert into training_items (block_id, position, exercise)
              values (${block}, 1, 'Strides')`,
        ),
      ),
    ).toContain('23505');
    await run(
      sql`insert into training_items (block_id, position, exercise)
          values (${block}, 2, 'Strides')`,
    );
  });

  it('requires result_measurement exactly when records_result is true, never points', async () => {
    const block = await newBlock(await newTraining());
    let position = 0;
    const insert = (records: boolean, measurement: string | null) =>
      run(
        sql`insert into training_items (block_id, position, exercise, records_result, result_measurement)
            values (${block}, ${++position}, 'Reps', ${records}, ${measurement}::measurement)`,
      );
    expect(await rejection(insert(true, null))).toContain('23514');
    expect(await rejection(insert(true, 'points'))).toContain('23514');
    expect(await rejection(insert(false, 'time'))).toContain('23514');
    await insert(true, 'time');
    await insert(true, 'distance');
    await insert(true, 'height');
    await insert(false, null);
  });

  it('defaults records_result to false', async () => {
    const block = await newBlock(await newTraining());
    const item = await id(
      sql`insert into training_items (block_id, position, exercise)
          values (${block}, 1, 'Warm up') returning id`,
    );
    const rows = await run(
      sql`select records_result, result_measurement from training_items where id = ${item}`,
    );
    expect(rows[0]).toMatchObject({ records_result: false, result_measurement: null });
  });

  it('allows one exclusion per (assignment, athlete)', async () => {
    const assignment = await newAssignmentForGroup();
    const athlete = await newAthlete();
    await run(
      sql`insert into training_assignment_exclusions (assignment_id, athlete_id, reason)
          values (${assignment}, ${athlete}, 'customized')`,
    );
    expect(
      await rejection(
        run(
          sql`insert into training_assignment_exclusions (assignment_id, athlete_id)
              values (${assignment}, ${athlete})`,
        ),
      ),
    ).toContain('23505');
  });

  it('allows one feedback per (assignment, athlete) and indexes feedback by assignment', async () => {
    const assignment = await newAssignmentForGroup();
    const athlete = await newAthlete();
    await run(
      sql`insert into training_feedbacks (assignment_id, athlete_id, completed)
          values (${assignment}, ${athlete}, true)`,
    );
    expect(
      await rejection(
        run(
          sql`insert into training_feedbacks (assignment_id, athlete_id, completed)
              values (${assignment}, ${athlete}, false)`,
        ),
      ),
    ).toContain('23505');
    const definitions = await indexDefinitions('training_feedbacks');
    expect(definitions.some((d) => d.includes('(assignment_id'))).toBe(true);
  });

  it('rejects an rpe outside 1 to 10 and accepts the bounds and null', async () => {
    const assignment = await newAssignmentForGroup();
    const insert = async (rpe: number | null) =>
      run(
        sql`insert into training_feedbacks (assignment_id, athlete_id, completed, rpe)
            values (${assignment}, ${await newAthlete()}, true, ${rpe})`,
      );
    expect(await rejection(insert(0))).toContain('23514');
    expect(await rejection(insert(11))).toContain('23514');
    await insert(1);
    await insert(10);
    await insert(null);
  });

  it('accepts a pain location only when there is pain', async () => {
    const assignment = await newAssignmentForGroup();
    const insert = async (hasPain: boolean | null, location: string | null) =>
      run(
        sql`insert into training_feedbacks (assignment_id, athlete_id, completed, has_pain, pain_location)
            values (${assignment}, ${await newAthlete()}, true, ${hasPain}, ${location})`,
      );
    expect(await rejection(insert(false, 'knee'))).toContain('23514');
    expect(await rejection(insert(null, 'knee'))).toContain('23514');
    await insert(true, 'knee');
    await insert(true, null);
    await insert(false, null);
    await insert(null, null);
  });

  it('accepts the four moods and rejects anything else', async () => {
    const assignment = await newAssignmentForGroup();
    const insert = async (mood: string) =>
      run(
        sql`insert into training_feedbacks (assignment_id, athlete_id, completed, mood)
            values (${assignment}, ${await newAthlete()}, true, ${mood}::mood)`,
      );
    for (const mood of ['exhausted', 'ok', 'good', 'great']) await insert(mood);
    expect(await rejection(insert('bad'))).toContain('22P02');
  });

  it('keeps one result per (feedback, item, repetition)', async () => {
    const block = await newBlock(await newTraining());
    const item = await id(
      sql`insert into training_items (block_id, position, exercise, records_result, result_measurement)
          values (${block}, 1, '200m', true, 'time') returning id`,
    );
    const feedback = await newFeedback();
    await run(
      sql`insert into training_item_results (feedback_id, item_id, set_number, result_text, result_value)
          values (${feedback}, ${item}, 1, '31"8', 31800)`,
    );
    expect(
      await rejection(
        run(
          sql`insert into training_item_results (feedback_id, item_id, set_number)
              values (${feedback}, ${item}, 1)`,
        ),
      ),
    ).toContain('23505');
    await run(
      sql`insert into training_item_results (feedback_id, item_id, set_number)
          values (${feedback}, ${item}, 2)`,
    );
  });

  it('stores comments, indexes them by feedback and caps the body at 2000 characters', async () => {
    const feedback = await newFeedback();
    const author = await newUser();
    const insert = (body: string) =>
      run(
        sql`insert into training_feedback_comments (feedback_id, author_user_id, body)
            values (${feedback}, ${author}, ${body})`,
      );
    await insert('a'.repeat(2000));
    expect(await rejection(insert('a'.repeat(2001)))).toContain('23514');
    const rows = await run(
      sql`select created_at, edited_at, deleted_at, deleted_by from training_feedback_comments
          where feedback_id = ${feedback}`,
    );
    expect(rows[0]!.created_at).toEqual(expect.any(String));
    expect(rows[0]).toMatchObject({ edited_at: null, deleted_at: null, deleted_by: null });
    const definitions = await indexDefinitions('training_feedback_comments');
    expect(definitions.some((d) => d.includes('(feedback_id'))).toBe(true);
  });

  it('stores seen markers keyed by (user, assignment, athlete) and (user, feedback)', async () => {
    const user = await newUser();
    const assignment = await newAssignmentForGroup();
    const athlete = await newAthlete();
    const sibling = await newAthlete();
    const feedback = await newFeedback();
    const view = (who: string) =>
      run(
        sql`insert into training_views (user_id, assignment_id, athlete_id)
            values (${user}, ${assignment}, ${who})`,
      );
    await view(athlete);
    expect(await rejection(view(athlete))).toContain('23505');
    await view(sibling); // another athlete of the same user and assignment is its own marker
    const read = () =>
      run(
        sql`insert into feedback_comment_reads (user_id, feedback_id, last_read_at)
            values (${user}, ${feedback}, now())`,
      );
    await read();
    expect(await rejection(read())).toContain('23505');
    const views = await run(
      sql`select seen_at from training_views
          where user_id = ${user} and assignment_id = ${assignment} and athlete_id = ${athlete}`,
    );
    expect(views[0]!.seen_at).toEqual(expect.any(String));
  });

  it('refuses to delete a parent that still has children and declares no cascades', async () => {
    const assignment = await newAssignmentForGroup();
    await newFeedback(assignment);
    expect(
      await rejection(run(sql`delete from training_assignments where id = ${assignment}`)),
    ).toContain('23503');
    const cascading = await run(
      sql`select tc.table_name, rc.constraint_name
          from information_schema.referential_constraints rc
          join information_schema.table_constraints tc on tc.constraint_name = rc.constraint_name
          where tc.table_name in (${sql.join(
            M5_TABLES.map((table) => sql`${table}`),
            sql`, `,
          )}) and rc.delete_rule <> 'NO ACTION'`,
    );
    expect(cascading).toHaveLength(0);
  });
});

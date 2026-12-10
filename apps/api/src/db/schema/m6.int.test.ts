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
const M6_TABLES = [
  'attendance_sessions',
  'attendance_records',
  'attendance_justifications',
  'attendance_month_reopenings',
  'scheduled_runs',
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

describe('M6 migration on top of M5 data', () => {
  let container: StartedPostgreSqlContainer;
  let url: string;
  let workDir: string;
  let assignmentId: string;
  let fileId: string;
  let userId: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    url = container.getConnectionUri();
    // Apply only the migrations that existed before M6 (the first five journal entries).
    workDir = await mkdtemp(join(tmpdir(), 'pre-m6-migrations-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, 5);
    await writeFile(journalPath, JSON.stringify(journal));
    const connection = createDb(url);
    try {
      await migrate(connection.db, { migrationsFolder: workDir });
      const id = async (query: ReturnType<typeof sql>): Promise<string> =>
        String((await connection.db.execute(query))[0]!.id);
      const person = await id(sql`insert into people (full_name) values ('Coach') returning id`);
      userId = await id(
        sql`insert into users (person_id, email) values (${person}, 'coach@example.com')
            returning id`,
      );
      const coach = await id(sql`insert into coaches (user_id) values (${userId}) returning id`);
      const athletePerson = await id(
        sql`insert into people (full_name) values ('Athlete') returning id`,
      );
      const athlete = await id(
        sql`insert into athletes (person_id, registration_number, enrolled_at)
            values (${athletePerson}, 1, '2026-01-01') returning id`,
      );
      fileId = await id(
        sql`insert into files (storage_key, bucket, original_name, mime_type, size_bytes, kind)
            values ('files/before-m6', 'private', 'plan.pdf', 'application/pdf', 10, 'training_pdf')
            returning id`,
      );
      const training = await id(
        sql`insert into trainings (coach_id, title, mode, pdf_file_id)
            values (${coach}, 'Training', 'pdf', ${fileId}) returning id`,
      );
      assignmentId = await id(
        sql`insert into training_assignments (training_id, athlete_id, date)
            values (${training}, ${athlete}, '2026-12-01') returning id`,
      );
      await connection.db.execute(
        sql`insert into foundation_settings (id, name, low_attendance_threshold)
            values (1, 'Fundação', 70)`,
      );
    } finally {
      await connection.close();
    }
  }, 120_000);

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
    await container.stop();
  });

  it('applies on a database with M5 data, keeping it and backfilling nothing', async () => {
    await runMigrations(url);
    const connection = createDb(url);
    try {
      const run = (query: ReturnType<typeof sql>) => connection.db.execute(query);
      const applied = await run(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
      // The M6 migration and every later one.
      const journal = JSON.parse(
        await readFile(join(drizzleFolder, 'meta', '_journal.json'), 'utf8'),
      ) as { entries: unknown[] };
      expect(applied[0]).toMatchObject({ n: journal.entries.length });
      for (const table of M6_TABLES) {
        const rows = await run(sql`select count(*)::int as n from ${sql.identifier(table)}`);
        expect(rows[0], table).toMatchObject({ n: 0 });
      }
      const settings = await run(
        sql`select name, low_attendance_threshold, low_attendance_min_days, notice_email
            from foundation_settings`,
      );
      expect([...settings]).toEqual([
        {
          name: 'Fundação',
          low_attendance_threshold: 70,
          low_attendance_min_days: 3,
          notice_email: null,
        },
      ]);
      const files = await run(sql`select kind from files where id = ${fileId}`);
      expect([...files]).toEqual([{ kind: 'training_pdf' }]);
      // The new enum value is usable once the migration's transaction has committed.
      await run(
        sql`insert into files (storage_key, bucket, original_name, mime_type, size_bytes, kind)
            values ('files/after-m6', 'private', 'note.pdf', 'application/pdf', 10,
                    'attendance_justification')`,
      );
      await run(
        sql`insert into attendance_sessions (assignment_id, date, opened_by)
            values (${assignmentId}, '2026-12-01', ${userId})`,
      );
    } finally {
      await connection.close();
    }
  });
});

describe('M6 schema', () => {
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
  const NOW = '2026-12-07T21:00:00Z';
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
    const coach = await id(sql`insert into coaches (user_id) values (${await newUser()})
        returning id`);
    const training = await id(
      sql`insert into trainings (coach_id, title, mode)
          values (${coach}, ${`Training ${++counter}`}, 'prescribed') returning id`,
    );
    return id(
      sql`insert into training_assignments (training_id, athlete_id, date)
          values (${training}, ${await newAthlete()}, '2026-12-07') returning id`,
    );
  };
  const newSession = async () =>
    id(
      sql`insert into attendance_sessions (assignment_id, date, opened_by)
          values (${await newAssignment()}, '2026-12-07', ${await newUser()}) returning id`,
    );
  const newFile = () =>
    id(
      sql`insert into files (storage_key, bucket, original_name, mime_type, size_bytes, kind)
          values (${`files/${crypto.randomUUID()}`}, 'private', 'a.pdf', 'application/pdf', 10,
                  'attendance_justification')
          returning id`,
    );
  const indexDefinitions = async (table: string) =>
    (await run(sql`select indexdef from pg_indexes where tablename = ${table}`)).map((row) =>
      String(row.indexdef),
    );
  const enumLabels = async (name: string) =>
    (
      await run(
        sql`select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
            where t.typname = ${name} order by e.enumsortorder`,
      )
    ).map((row) => row.enumlabel);

  it('creates every M6 table', async () => {
    const tables = await run(
      sql`select table_name from information_schema.tables where table_schema = 'public'`,
    );
    const names = tables.map((row) => row.table_name);
    for (const table of M6_TABLES) expect(names).toContain(table);
  });

  it('creates the M6 enums with the agreed values and extends file_kind', async () => {
    expect(await enumLabels('attendance_status')).toEqual(['present', 'absent', 'excused']);
    expect(await enumLabels('justification_status')).toEqual([
      'pending',
      'accepted',
      'refused',
      'cancelled',
    ]);
    expect(await enumLabels('file_kind')).toEqual([
      'enrollment_document',
      'athlete_document',
      'athlete_photo',
      'site_image',
      'training_pdf',
      'attendance_justification',
      // Added by the M7 events migration (M7-D11).
      'event_authorization_template',
      'travel_authorization',
      // Added by the M8 feed migration (M8-D6).
      'post_image',
    ]);
  });

  it('declares exactly the agreed foreign keys, none of them cascading', async () => {
    const rows = await run(
      sql`select kcu.table_name || '.' || kcu.column_name || ' -> ' || ccu.table_name as fk,
                 rc.delete_rule, rc.update_rule
          from information_schema.referential_constraints rc
          join information_schema.key_column_usage kcu
            on kcu.constraint_name = rc.constraint_name
          join information_schema.constraint_column_usage ccu
            on ccu.constraint_name = rc.constraint_name
          where kcu.table_name in (${sql.join(
            M6_TABLES.map((table) => sql`${table}`),
            sql`, `,
          )})`,
    );
    expect(rows.map((row) => row.fk).sort()).toEqual([
      'attendance_justifications.athlete_id -> athletes',
      'attendance_justifications.decided_by -> users',
      'attendance_justifications.file_id -> files',
      'attendance_justifications.submitted_by -> users',
      'attendance_month_reopenings.closed_by -> users',
      'attendance_month_reopenings.reopened_by -> users',
      'attendance_records.athlete_id -> athletes',
      'attendance_records.marked_by -> users',
      'attendance_records.removed_by -> users',
      'attendance_records.session_id -> attendance_sessions',
      'attendance_sessions.assignment_id -> training_assignments',
      // Added by the M7 event sessions migration (M7-D33).
      'attendance_sessions.event_id -> events',
      'attendance_sessions.opened_by -> users',
    ]);
    for (const row of rows) {
      expect(row, String(row.fk)).toMatchObject({
        delete_rule: 'NO ACTION',
        update_rule: 'NO ACTION',
      });
    }
  });

  describe('attendance_sessions', () => {
    it('keeps at most one session per assignment', async () => {
      const assignment = await newAssignment();
      const user = await newUser();
      const open = (target: string) =>
        run(
          sql`insert into attendance_sessions (assignment_id, date, opened_by)
              values (${target}, '2026-12-07', ${user})`,
        );
      await open(assignment);
      expect(await rejection(open(assignment))).toContain('23505');
      await open(await newAssignment());
    });

    it('requires the assignment, the date and who opened it, and stamps opened_at', async () => {
      const assignment = await newAssignment();
      const user = await newUser();
      const insert = (target: string | null, date: string | null, opener: string | null) =>
        run(
          sql`insert into attendance_sessions (assignment_id, date, opened_by)
              values (${target}, ${date}, ${opener})`,
        );
      // M7 made the column nullable: the one-source CHECK refuses it now (M7-D33).
      expect(await rejection(insert(null, '2026-12-07', user))).toContain(
        'attendance_sessions_one_source',
      );
      expect(await rejection(insert(assignment, null, user))).toContain('23502');
      expect(await rejection(insert(assignment, '2026-12-07', null))).toContain('23502');
      expect(await rejection(insert(UNKNOWN, '2026-12-07', user))).toContain('23503');
      await insert(assignment, '2026-12-07', user);
      const rows = await run(
        sql`select opened_at from attendance_sessions where assignment_id = ${assignment}`,
      );
      expect(rows[0]!.opened_at).toEqual(expect.any(String));
    });

    it('refuses to delete an assignment that has a session', async () => {
      const assignment = await newAssignment();
      await run(
        sql`insert into attendance_sessions (assignment_id, date, opened_by)
            values (${assignment}, '2026-12-07', ${await newUser()})`,
      );
      expect(
        await rejection(run(sql`delete from training_assignments where id = ${assignment}`)),
      ).toContain('23503');
    });

    it('indexes sessions by date', async () => {
      const definitions = await indexDefinitions('attendance_sessions');
      expect(definitions.some((d) => d.endsWith('(date)'))).toBe(true);
    });
  });

  describe('attendance_records', () => {
    it('keeps one record per (session, athlete)', async () => {
      const session = await newSession();
      const athlete = await newAthlete();
      const insert = (target: string, who: string) =>
        run(
          sql`insert into attendance_records (session_id, athlete_id)
              values (${target}, ${who})`,
        );
      await insert(session, athlete);
      expect(await rejection(insert(session, athlete))).toContain('23505');
      await insert(session, await newAthlete());
      await insert(await newSession(), athlete);
    });

    it('starts not marked, not added and not removed', async () => {
      const session = await newSession();
      const athlete = await newAthlete();
      await run(
        sql`insert into attendance_records (session_id, athlete_id)
            values (${session}, ${athlete})`,
      );
      const rows = await run(
        sql`select status, note, marked_at, marked_by, added, removed_at, removed_by,
                   removed_reason
            from attendance_records where session_id = ${session} and athlete_id = ${athlete}`,
      );
      expect([...rows]).toEqual([
        {
          status: null,
          note: null,
          marked_at: null,
          marked_by: null,
          added: false,
          removed_at: null,
          removed_by: null,
          removed_reason: null,
        },
      ]);
    });

    it('accepts the three statuses and rejects anything else', async () => {
      const session = await newSession();
      const insert = async (status: string) =>
        run(
          sql`insert into attendance_records (session_id, athlete_id, status)
              values (${session}, ${await newAthlete()}, ${status}::attendance_status)`,
        );
      for (const status of ['present', 'absent', 'excused']) await insert(status);
      expect(await rejection(insert('late'))).toContain('22P02');
    });

    // [marked_at, marked_by, accepted]
    it.each([
      [false, false, true],
      [true, true, true],
      [true, false, false],
      [false, true, false],
    ])('with marked_at set: %s and marked_by set: %s, accepts: %s', async (at, by, accepted) => {
      const session = await newSession();
      const athlete = await newAthlete();
      const insert = run(
        sql`insert into attendance_records (session_id, athlete_id, status, marked_at, marked_by)
            values (${session}, ${athlete}, 'present', ${at ? NOW : null},
                    ${by ? await newUser() : null})`,
      );
      if (accepted) await insert;
      else expect(await rejection(insert)).toContain('attendance_records_marked_pair');
    });

    it('does not tie the status to the mark columns: "Afastado" and a cleared mark', async () => {
      const session = await newSession();
      // On leave at opening: excused with a note, marked by nobody (M6-D5).
      await run(
        sql`insert into attendance_records (session_id, athlete_id, status, note)
            values (${session}, ${await newAthlete()}, 'excused', 'Afastado')`,
      );
      // A mark that clears the status still says who tapped and when (M6-D7).
      await run(
        sql`insert into attendance_records (session_id, athlete_id, status, marked_at, marked_by)
            values (${session}, ${await newAthlete()}, null, ${NOW}, ${await newUser()})`,
      );
    });

    // [removed_at, removed_by, removed_reason, accepted]
    it.each([
      [false, false, false, true],
      [true, true, true, true],
      [true, false, false, false],
      [false, true, false, false],
      [false, false, true, false],
      [true, true, false, false],
      [true, false, true, false],
      [false, true, true, false],
    ])(
      'with removed_at: %s, removed_by: %s and removed_reason: %s, accepts: %s',
      async (at, by, reason, accepted) => {
        const session = await newSession();
        const athlete = await newAthlete();
        const insert = run(
          sql`insert into attendance_records
                (session_id, athlete_id, removed_at, removed_by, removed_reason)
              values (${session}, ${athlete}, ${at ? NOW : null},
                      ${by ? await newUser() : null}, ${reason ? 'saiu do grupo' : null})`,
        );
        if (accepted) await insert;
        else expect(await rejection(insert)).toContain('attendance_records_removal_complete');
      },
    );

    it('rejects an update that leaves a removal half cleared', async () => {
      const session = await newSession();
      const athlete = await newAthlete();
      await run(
        sql`insert into attendance_records
              (session_id, athlete_id, removed_at, removed_by, removed_reason)
            values (${session}, ${athlete}, ${NOW}, ${await newUser()}, 'saiu do grupo')`,
      );
      const where = sql`where session_id = ${session} and athlete_id = ${athlete}`;
      expect(
        await rejection(run(sql`update attendance_records set removed_at = null ${where}`)),
      ).toContain('attendance_records_removal_complete');
      await run(
        sql`update attendance_records
            set removed_at = null, removed_by = null, removed_reason = null ${where}`,
      );
    });

    it('indexes records by athlete', async () => {
      const definitions = await indexDefinitions('attendance_records');
      expect(definitions.some((d) => d.endsWith('(athlete_id)'))).toBe(true);
    });
  });

  describe('attendance_justifications', () => {
    interface Justification {
      from?: string | null;
      to?: string | null;
      reason?: string | null;
      file?: string | null;
      status?: string;
      submittedBy?: string | null;
      decidedBy?: string | null;
      decidedAt?: string | null;
      note?: string | null;
    }
    const justify = async (values: Justification = {}) => {
      const {
        from = '2026-12-07',
        to = '2026-12-07',
        reason = 'Consulta',
        file = null,
        status = 'pending',
        submittedBy,
        decidedBy = null,
        decidedAt = null,
        note = null,
      } = values;
      const athlete = await newAthlete();
      const submitter = submittedBy === undefined ? await newUser() : submittedBy;
      return id(
        sql`insert into attendance_justifications
              (athlete_id, from_date, to_date, reason, file_id, status, submitted_by,
               decided_by, decided_at, decision_note)
            values (${athlete}, ${from}, ${to}, ${reason}, ${file},
                    ${status}::justification_status, ${submitter}, ${decidedBy}, ${decidedAt},
                    ${note})
            returning id`,
      );
    };

    it('starts pending and undecided, stamping submitted_at', async () => {
      const row = await id(
        sql`insert into attendance_justifications
              (athlete_id, from_date, to_date, reason, submitted_by)
            values (${await newAthlete()}, '2026-12-07', '2026-12-08', 'Viagem', ${await newUser()})
            returning id`,
      );
      const rows = await run(
        sql`select status, file_id, decided_by, decided_at, decision_note, submitted_at
            from attendance_justifications where id = ${row}`,
      );
      expect(rows[0]).toMatchObject({
        status: 'pending',
        file_id: null,
        decided_by: null,
        decided_at: null,
        decision_note: null,
      });
      expect(rows[0]!.submitted_at).toEqual(expect.any(String));
    });

    it('requires the period, the reason and the submitter', async () => {
      expect(await rejection(justify({ from: null }))).toContain('23502');
      expect(await rejection(justify({ to: null }))).toContain('23502');
      expect(await rejection(justify({ reason: null }))).toContain('23502');
      expect(await rejection(justify({ submittedBy: null }))).toContain('23502');
    });

    it('rejects a period that ends before it starts', async () => {
      expect(await rejection(justify({ from: '2026-12-08', to: '2026-12-07' }))).toContain(
        'attendance_justifications_to_after_from',
      );
      await justify({ from: '2026-12-07', to: '2026-12-07' });
    });

    it('rejects a period longer than 31 days, counting both ends', async () => {
      // 31 days: 12-01 to 12-31. 32 days: 12-01 to 01-01.
      await justify({ from: '2026-12-01', to: '2026-12-31' });
      expect(await rejection(justify({ from: '2026-12-01', to: '2027-01-01' }))).toContain(
        'attendance_justifications_max_days',
      );
      // Across a month edge: February 2027 has 28 days.
      await justify({ from: '2027-02-01', to: '2027-03-03' });
      expect(await rejection(justify({ from: '2027-02-01', to: '2027-03-04' }))).toContain(
        'attendance_justifications_max_days',
      );
    });

    const DECIDED = ['accepted', 'refused'];
    const cases = ['pending', 'accepted', 'refused', 'cancelled'].flatMap((status) =>
      [
        [false, false],
        [true, false],
        [false, true],
        [true, true],
      ].map(([by, at]) => ({
        status,
        by: by!,
        at: at!,
        accepted: DECIDED.includes(status) ? by! && at! : !by && !at,
      })),
    );

    it.each(cases)(
      '$status with decided_by: $by and decided_at: $at, accepts: $accepted',
      async ({ status, by, at, accepted }) => {
        const insert = justify({
          status,
          decidedBy: by ? await newUser() : null,
          decidedAt: at ? NOW : null,
        });
        if (accepted) await insert;
        else expect(await rejection(insert)).toContain('attendance_justifications_decided_columns');
      },
    );

    it('keeps the decision note optional on a decision', async () => {
      const decidedBy = await newUser();
      await justify({ status: 'refused', decidedBy, decidedAt: NOW, note: 'Sem comprovante' });
      await justify({ status: 'accepted', decidedBy, decidedAt: NOW });
    });

    it('rejects an unknown status', async () => {
      expect(await rejection(justify({ status: 'expired' }))).toContain('22P02');
    });

    it('links a file to at most one justification, any number having none', async () => {
      const file = await newFile();
      await justify({ file });
      expect(await rejection(justify({ file }))).toContain('23505');
      await justify({ file: await newFile() });
      await justify();
      await justify();
    });

    it('indexes by athlete and period, and by status', async () => {
      const definitions = await indexDefinitions('attendance_justifications');
      expect(definitions.some((d) => d.endsWith('(athlete_id, from_date, to_date)'))).toBe(true);
      expect(definitions.some((d) => d.endsWith('(status)'))).toBe(true);
    });
  });

  describe('attendance_month_reopenings', () => {
    const reopen = async (month: string) =>
      id(
        sql`insert into attendance_month_reopenings (month, reason, reopened_by, closes_at)
            values (${month}, 'Correção', ${await newUser()}, '2026-12-15T12:00:00Z')
            returning id`,
      );
    const close = async (reopening: string) =>
      run(
        sql`update attendance_month_reopenings
            set closed_at = ${NOW}, closed_by = ${await newUser()} where id = ${reopening}`,
      );

    it('allows one open reopening per month', async () => {
      await reopen('2026-10-01');
      expect(await rejection(reopen('2026-10-01'))).toContain(
        'attendance_month_reopenings_open_month_unique',
      );
      await reopen('2026-09-01');
    });

    it('keeps any number of closed reopenings next to the open one', async () => {
      await close(await reopen('2026-08-01'));
      await close(await reopen('2026-08-01'));
      await reopen('2026-08-01');
      const rows = await run(
        sql`select count(*)::int as n from attendance_month_reopenings where month = '2026-08-01'`,
      );
      expect(rows[0]).toMatchObject({ n: 3 });
    });

    it('starts open, stamping reopened_at', async () => {
      const reopening = await reopen('2026-07-01');
      const rows = await run(
        sql`select reopened_at, closed_at, closed_by from attendance_month_reopenings
            where id = ${reopening}`,
      );
      expect(rows[0]).toMatchObject({ closed_at: null, closed_by: null });
      expect(rows[0]!.reopened_at).toEqual(expect.any(String));
    });

    it('requires the month, the reason, the author and when it closes again', async () => {
      const user = await newUser();
      const insert = (
        month: string | null,
        reason: string | null,
        author: string | null,
        closesAt: string | null,
      ) =>
        run(
          sql`insert into attendance_month_reopenings (month, reason, reopened_by, closes_at)
              values (${month}, ${reason}, ${author}, ${closesAt})`,
        );
      expect(await rejection(insert(null, 'Correção', user, NOW))).toContain('23502');
      expect(await rejection(insert('2026-06-01', null, user, NOW))).toContain('23502');
      expect(await rejection(insert('2026-06-01', 'Correção', null, NOW))).toContain('23502');
      expect(await rejection(insert('2026-06-01', 'Correção', user, null))).toContain('23502');
      await insert('2026-06-01', 'Correção', user, NOW);
    });
  });

  describe('scheduled_runs', () => {
    const record = (job: string | null, period: string | null) =>
      run(sql`insert into scheduled_runs (job, period) values (${job}, ${period})`);

    it('records a job once per period', async () => {
      await record('attendance_monthly', '2026-11');
      expect(await rejection(record('attendance_monthly', '2026-11'))).toContain('23505');
      await record('attendance_monthly', '2026-12');
      await record('other_job', '2026-11');
    });

    it('requires the job and the period, and stamps ran_at', async () => {
      expect(await rejection(record(null, '2026-10'))).toContain('23502');
      expect(await rejection(record('attendance_monthly', null))).toContain('23502');
      await record('attendance_monthly', '2026-10');
      const rows = await run(
        sql`select ran_at from scheduled_runs
            where job = 'attendance_monthly' and period = '2026-10'`,
      );
      expect(rows[0]!.ran_at).toEqual(expect.any(String));
    });
  });

  it('adds a nullable notice_email to the foundation settings', async () => {
    const columns = await run(
      sql`select data_type, is_nullable, column_default from information_schema.columns
          where table_schema = 'public' and table_name = 'foundation_settings'
            and column_name = 'notice_email'`,
    );
    expect([...columns]).toEqual([
      { data_type: 'character varying', is_nullable: 'YES', column_default: null },
    ]);
  });
});

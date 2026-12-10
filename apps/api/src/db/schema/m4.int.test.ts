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
const M4_TABLES = [
  'files',
  'categories',
  'technical_levels',
  'modalities',
  'disciplines',
  'document_types',
  'locations',
  'athletes',
  'athlete_modalities',
  'athlete_level_history',
  'athlete_socioeconomic',
  'athlete_guardians',
  'enrollments',
  'enrollment_files',
  'athlete_documents',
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

describe('M4 migration on top of M3 data', () => {
  let container: StartedPostgreSqlContainer;
  let url: string;
  let workDir: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    url = container.getConnectionUri();
    // Apply only the M1 and M3 migrations (the first two journal entries).
    workDir = await mkdtemp(join(tmpdir(), 'm3-migrations-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, 2);
    await writeFile(journalPath, JSON.stringify(journal));
    const connection = createDb(url);
    try {
      await migrate(connection.db, { migrationsFolder: workDir });
      await connection.db.execute(
        sql`insert into people (id, full_name, cpf, photo_file_id)
            values ('00000000-0000-4000-8000-000000000001', 'Maria M3', '11122233344', null)`,
      );
      await connection.db.execute(
        sql`insert into users (person_id, email)
            values ('00000000-0000-4000-8000-000000000001', 'maria@example.com')`,
      );
    } finally {
      await connection.close();
    }
  }, 120_000);

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
    await container.stop();
  });

  it('applies on a database that already holds M3 people and users, leaving them intact', async () => {
    await runMigrations(url);
    const connection = createDb(url);
    try {
      const people = await connection.db.execute(
        sql`select p.full_name, u.email from people p join users u on u.person_id = p.id`,
      );
      expect(people).toHaveLength(1);
      expect(people[0]).toMatchObject({ full_name: 'Maria M3', email: 'maria@example.com' });
      const tables = await connection.db.execute(
        sql`select table_name from information_schema.tables where table_schema = 'public'`,
      );
      const names = tables.map((row) => row.table_name);
      for (const table of M4_TABLES) expect(names).toContain(table);
    } finally {
      await connection.close();
    }
  });
});

describe('M4 schema', () => {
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

  const newFile = (kind = 'athlete_document') =>
    id(
      sql`insert into files (storage_key, bucket, original_name, mime_type, size_bytes, kind)
          values (${`files/${++counter}-${crypto.randomUUID()}`}, 'private', 'a.pdf', 'application/pdf', 10, ${kind}::file_kind)
          returning id`,
    );
  const newPerson = () =>
    id(sql`insert into people (full_name) values (${`Person ${++counter}`}) returning id`);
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
  const newModality = () =>
    id(sql`insert into modalities (name) values (${`Modality ${++counter}`}) returning id`);
  const newDocumentType = () =>
    id(
      sql`insert into document_types (name, requirement) values (${`Doc ${++counter}`}, 'optional') returning id`,
    );
  const newEnrollment = () =>
    id(
      sql`insert into enrollments (protocol, form_data, submitted_at)
          values (${`INS-2026-${++counter}`}, '{}'::jsonb, now()) returning id`,
    );

  it('creates the M4 enums', async () => {
    const enums = await run(sql`select typname from pg_type where typtype = 'e'`);
    const names = enums.map((row) => row.typname);
    for (const name of [
      'athlete_status',
      'guardian_relationship',
      'enrollment_status',
      'document_requirement',
      'document_status',
      'measurement',
      'better_direction',
      'file_kind',
    ]) {
      expect(names).toContain(name);
    }
  });

  it('defines file_kind in the agreed order', async () => {
    const rows = await run(
      sql`select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
          where t.typname = 'file_kind' order by e.enumsortorder`,
    );
    expect(rows.map((row) => row.enumlabel)).toEqual([
      'enrollment_document',
      'athlete_document',
      'athlete_photo',
      'site_image',
      // Added by the M5 migration (M5-D15).
      'training_pdf',
      // Added by the M6 migration (M6-D14).
      'attendance_justification',
      // Added by the M7 events migration (M7-D11).
      'event_authorization_template',
      'travel_authorization',
      // Added by the M8 feed migration (M8-D6).
      'post_image',
    ]);
  });

  it('rejects a file without a kind', async () => {
    const message = await rejection(
      run(
        sql`insert into files (storage_key, bucket, original_name, mime_type, size_bytes)
            values (${`files/${crypto.randomUUID()}`}, 'private', 'a.pdf', 'application/pdf', 10)`,
      ),
    );
    expect(message).toContain('23502');
  });

  it('rejects people.photo_file_id pointing at an unknown file', async () => {
    const message = await rejection(
      run(sql`insert into people (full_name, photo_file_id) values ('X', ${UNKNOWN})`),
    );
    expect(message).toContain('23503');
  });

  it('accepts people.photo_file_id pointing at an existing file', async () => {
    const file = await newFile('athlete_photo');
    await run(sql`insert into people (full_name, photo_file_id) values ('Y', ${file})`);
  });

  it('allows one primary guardian per athlete and rejects a second', async () => {
    const athlete = await newAthlete();
    const first = await newPerson();
    const second = await newPerson();
    await run(
      sql`insert into athlete_guardians (athlete_id, guardian_person_id, relationship, is_primary)
          values (${athlete}, ${first}, 'mother', true)`,
    );
    await run(
      sql`insert into athlete_guardians (athlete_id, guardian_person_id, relationship, is_primary)
          values (${athlete}, ${second}, 'father', false)`,
    );
    const message = await rejection(
      run(
        sql`update athlete_guardians set is_primary = true
            where athlete_id = ${athlete} and guardian_person_id = ${second}`,
      ),
    );
    expect(message).toContain('23505');
  });

  it('rejects the same guardian linked twice to one athlete', async () => {
    const athlete = await newAthlete();
    const guardian = await newPerson();
    await run(
      sql`insert into athlete_guardians (athlete_id, guardian_person_id, relationship)
          values (${athlete}, ${guardian}, 'mother')`,
    );
    const message = await rejection(
      run(
        sql`insert into athlete_guardians (athlete_id, guardian_person_id, relationship)
            values (${athlete}, ${guardian}, 'father')`,
      ),
    );
    expect(message).toContain('23505');
  });

  it('indexes athlete_guardians by guardian_person_id for the derived-roles lookup', async () => {
    const rows = await run(
      sql`select indexname, indexdef from pg_indexes
          where tablename = 'athlete_guardians'
            and indexname = 'athlete_guardians_guardian_person_id_idx'`,
    );
    expect(rows).toHaveLength(1);
    const definition = String(rows[0]!.indexdef);
    expect(definition).toContain('(guardian_person_id)');
    expect(definition).not.toContain('UNIQUE');
  });

  it('rejects two open rows for the same athlete and modality, allows a closed one', async () => {
    const athlete = await newAthlete();
    const modality = await newModality();
    await run(
      sql`insert into athlete_modalities (athlete_id, modality_id, started_at, ended_at)
          values (${athlete}, ${modality}, '2025-01-01', '2025-06-01')`,
    );
    await run(
      sql`insert into athlete_modalities (athlete_id, modality_id, started_at)
          values (${athlete}, ${modality}, '2025-07-01')`,
    );
    const message = await rejection(
      run(
        sql`insert into athlete_modalities (athlete_id, modality_id, started_at)
            values (${athlete}, ${modality}, '2026-01-01')`,
      ),
    );
    expect(message).toContain('23505');
  });

  it('rejects a duplicate (athlete, document type, version)', async () => {
    const athlete = await newAthlete();
    const type = await newDocumentType();
    const first = await newFile();
    const second = await newFile();
    await run(
      sql`insert into athlete_documents (athlete_id, document_type_id, file_id, version)
          values (${athlete}, ${type}, ${first}, 1)`,
    );
    const message = await rejection(
      run(
        sql`insert into athlete_documents (athlete_id, document_type_id, file_id, version)
            values (${athlete}, ${type}, ${second}, 1)`,
      ),
    );
    expect(message).toContain('23505');
    await run(
      sql`insert into athlete_documents (athlete_id, document_type_id, file_id, version)
          values (${athlete}, ${type}, ${second}, 2)`,
    );
  });

  it('keeps athlete_documents.event_participation_id as a plain uuid with no foreign key', async () => {
    const athlete = await newAthlete();
    const type = await newDocumentType();
    const file = await newFile();
    await run(
      sql`insert into athlete_documents (athlete_id, document_type_id, file_id, event_participation_id)
          values (${athlete}, ${type}, ${file}, ${UNKNOWN})`,
    );
  });

  it('links an enrollment file and rejects linking the same file twice', async () => {
    const enrollment = await newEnrollment();
    const other = await newEnrollment();
    const type = await newDocumentType();
    const file = await newFile('enrollment_document');
    await run(
      sql`insert into enrollment_files (enrollment_id, file_id, document_type_id)
          values (${enrollment}, ${file}, ${type})`,
    );
    const message = await rejection(
      run(
        sql`insert into enrollment_files (enrollment_id, file_id, document_type_id)
            values (${other}, ${file}, ${type})`,
      ),
    );
    expect(message).toContain('23505');
  });

  it('rejects enrollment_files rows pointing at an unknown enrollment, file or document type', async () => {
    const enrollment = await newEnrollment();
    const type = await newDocumentType();
    const file = await newFile('enrollment_document');
    const insert = (e: string, f: string, t: string) =>
      run(
        sql`insert into enrollment_files (enrollment_id, file_id, document_type_id)
            values (${e}, ${f}, ${t})`,
      );
    expect(await rejection(insert(UNKNOWN, file, type))).toContain('23503');
    expect(await rejection(insert(enrollment, UNKNOWN, type))).toContain('23503');
    expect(await rejection(insert(enrollment, file, UNKNOWN))).toContain('23503');
  });

  it('does not cascade deletes from enrollments or files into enrollment_files', async () => {
    const enrollment = await newEnrollment();
    const type = await newDocumentType();
    const file = await newFile('enrollment_document');
    await run(
      sql`insert into enrollment_files (enrollment_id, file_id, document_type_id)
          values (${enrollment}, ${file}, ${type})`,
    );
    expect(await rejection(run(sql`delete from enrollments where id = ${enrollment}`))).toContain(
      '23503',
    );
    expect(await rejection(run(sql`delete from files where id = ${file}`))).toContain('23503');
  });

  it('hands out increasing numbers from both sequences', async () => {
    for (const name of ['athlete_registration_seq', 'enrollment_protocol_seq']) {
      const first = Number((await run(sql.raw(`select nextval('${name}') as n`)))[0]!.n);
      const second = Number((await run(sql.raw(`select nextval('${name}') as n`)))[0]!.n);
      expect(second).toBeGreaterThan(first);
    }
  });

  it('rejects a duplicate enrollment protocol and a duplicate registration number', async () => {
    const person = await newPerson();
    const other = await newPerson();
    await run(
      sql`insert into athletes (person_id, registration_number, enrolled_at)
          values (${person}, 900001, '2026-01-01')`,
    );
    expect(
      await rejection(
        run(
          sql`insert into athletes (person_id, registration_number, enrolled_at)
              values (${other}, 900001, '2026-01-01')`,
        ),
      ),
    ).toContain('23505');
    await run(
      sql`insert into enrollments (protocol, form_data, submitted_at) values ('INS-2026-DUP', '{}', now())`,
    );
    expect(
      await rejection(
        run(
          sql`insert into enrollments (protocol, form_data, submitted_at) values ('INS-2026-DUP', '{}', now())`,
        ),
      ),
    ).toContain('23505');
  });
});

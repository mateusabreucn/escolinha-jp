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
import { runSeed } from '../seed.js';

const drizzleFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url));
/** Journal entries that existed before the S1 catalogue migration. */
const BEFORE_S1 = 6;
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

// The M4 seed as it ran on real databases, frozen here: the current seed writes columns that do
// not exist before S1, and later changes to it must not change what this upgrade starts from.
const M4_CATEGORIES = [
  ['Iniciação', 'initiation'],
  ['Sub-14', 'u14'],
  ['Sub-16', 'u16'],
  ['Sub-18', 'u18'],
  ['Sub-20', 'u20'],
  ['Sub-23', 'u23'],
  ['Adulto', 'adult'],
] as const;
const M4_MODALITIES = [
  {
    name: 'Corrida',
    code: 'running',
    children: [
      ['Velocidade', 'sprints'],
      ['Meio-fundo', 'middle_distance'],
      ['Fundo', 'long_distance'],
      ['Barreiras', 'hurdles'],
    ],
  },
  {
    name: 'Campo',
    code: 'field',
    children: [
      ['Saltos', 'jumps'],
      ['Arremessos', 'throws'],
    ],
  },
] as const;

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

const queries = (connection: DbConnection) => {
  const run = (query: ReturnType<typeof sql>) => connection.db.execute(query);
  const id = async (query: ReturnType<typeof sql>): Promise<string> =>
    String((await run(query))[0]!.id);
  return { run, id };
};

interface PreS1Database {
  url: string;
  connection: DbConnection;
  stop(): Promise<void>;
}

/** A database migrated only up to M6, holding the M4 seed and one discipline per measurement. */
async function startSeededPreS1Database(): Promise<PreS1Database> {
  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer(
    'postgres:18-alpine',
  ).start();
  const url = container.getConnectionUri();
  const workDir = await mkdtemp(join(tmpdir(), 'pre-s1-migrations-'));
  await cp(drizzleFolder, workDir, { recursive: true });
  const journalPath = join(workDir, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
  journal.entries = journal.entries.slice(0, BEFORE_S1);
  await writeFile(journalPath, JSON.stringify(journal));

  const connection = createDb(url);
  await migrate(connection.db, { migrationsFolder: workDir });
  await rm(workDir, { recursive: true, force: true });

  const { run, id } = queries(connection);
  for (const [index, [name]] of M4_CATEGORIES.entries()) {
    await run(sql`insert into categories (name, position) values (${name}, ${index + 1})`);
  }
  for (const parent of M4_MODALITIES) {
    const parentId = await id(
      sql`insert into modalities (name) values (${parent.name}) returning id`,
    );
    for (const [name] of parent.children) {
      await run(sql`insert into modalities (name, parent_id) values (${name}, ${parentId})`);
    }
  }
  for (const [name, measurement, better] of [
    ['100 m', 'time', 'lower'],
    ['Salto em distância', 'distance', 'higher'],
    ['Salto em altura', 'height', 'higher'],
    ['Pentatlo', 'points', 'higher'],
  ] as const) {
    await run(
      sql`insert into disciplines (modality_id, name, measurement, better)
          select id, ${name}, ${measurement}, ${better} from modalities where name = 'Corrida'`,
    );
  }

  return {
    url,
    connection,
    stop: async () => {
      await connection.close();
      await container.stop();
    },
  };
}

describe('S1 catalogue migration on a database with the M4 seed', () => {
  let database: PreS1Database;

  beforeAll(async () => {
    database = await startSeededPreS1Database();
    await runMigrations(database.url);
  }, 120_000);
  afterAll(() => database.stop());

  const run = (query: ReturnType<typeof sql>) => database.connection.db.execute(query);

  it('gives every default category its code', async () => {
    const rows = await run(sql`select name, code from categories order by position`);

    expect(rows.map((row) => [row.name, row.code])).toEqual(M4_CATEGORIES);
  });

  it('gives every default modality its code', async () => {
    const rows = await run(sql`select name, code from modalities`);

    const expected = M4_MODALITIES.flatMap((parent) => [
      [parent.name, parent.code],
      ...parent.children,
    ]);
    expect(rows.map((row) => [row.name, row.code]).sort()).toEqual(expected.sort());
  });

  it('marks the existing points discipline as combined and the others as individual', async () => {
    const rows = await run(
      sql`select name, kind, code, distance_m, wind_measured, official from disciplines
          order by name`,
    );

    const untouched = { code: null, distance_m: null, wind_measured: false, official: false };
    expect([...rows]).toEqual([
      { name: '100 m', kind: 'individual', ...untouched },
      { name: 'Pentatlo', kind: 'combined', ...untouched },
      { name: 'Salto em altura', kind: 'individual', ...untouched },
      { name: 'Salto em distância', kind: 'individual', ...untouched },
    ]);
  });

  it('takes the deploy seed and ends with the codes of a fresh database', async () => {
    const fresh = await startTestDatabase();
    const freshConnection = createDb(fresh.url);
    try {
      await runSeed(fresh.url);
      await runSeed(database.url);

      const codes = sql`select 'category' as kind, code from categories
          union all select 'modality', code from modalities
          union all select 'discipline', code from disciplines where code is not null
          union all select 'document', code from document_types
          order by 1, 2`;
      expect([...(await run(codes))]).toEqual([...(await freshConnection.db.execute(codes))]);
      // The three disciplines with catalogue names are the catalogue ones; "Pentatlo" is not one.
      const counts = await run(
        sql`select (select count(*) from categories)::int as categories,
                   (select count(*) from modalities)::int as modalities,
                   (select count(*) from disciplines)::int as disciplines`,
      );
      expect(counts[0]).toEqual({ categories: 7, modalities: 14, disciplines: 82 });
    } finally {
      await freshConnection.close();
      await fresh.stop();
    }
  }, 120_000);
});

describe('S1 backfill on catalogues management has edited', () => {
  let database: PreS1Database;
  let spareModality: string;
  let spareCategory: string;
  let looseModality: string;

  beforeAll(async () => {
    database = await startSeededPreS1Database();
    const { run, id } = queries(database.connection);
    await run(sql`update modalities set name = 'Provas de rua' where name = 'Fundo'`);
    await run(sql`update categories set name = 'Sub-23 (extra)' where name = 'Sub-23'`);
    await run(sql`insert into modalities (name) values ('Marcha')`);
    // Names are not unique: a retired copy of a default name must not take the code, nor break
    // the migration on the unique constraint.
    spareModality = await id(
      sql`insert into modalities (name, active) values ('Saltos', false) returning id`,
    );
    spareCategory = await id(
      sql`insert into categories (name, position, active) values ('Sub-14', 0, false)
          returning id`,
    );
    // An active top-level "Arremessos" beside the seeded child of Campo.
    looseModality = await id(sql`insert into modalities (name) values ('Arremessos') returning id`);
    await runMigrations(database.url);
  }, 120_000);
  afterAll(() => database.stop());

  const run = (query: ReturnType<typeof sql>) => database.connection.db.execute(query);

  it('leaves a renamed or added row without a code', async () => {
    const rows = await run(
      sql`select name, code from modalities where name in ('Provas de rua', 'Marcha')
          union all
          select name, code from categories where name = 'Sub-23 (extra)'
          order by name`,
    );

    expect([...rows]).toEqual([
      { name: 'Marcha', code: null },
      { name: 'Provas de rua', code: null },
      { name: 'Sub-23 (extra)', code: null },
    ]);
    const taken = await run(
      sql`select code from modalities where code = 'long_distance'
          union all select code from categories where code = 'u23'`,
    );
    expect(taken).toHaveLength(0);
  });

  it('codes the active row when a default name appears twice', async () => {
    const modalities = await run(
      sql`select id = ${spareModality} as spare, code from modalities where name = 'Saltos'
          order by spare`,
    );
    const categories = await run(
      sql`select id = ${spareCategory} as spare, code from categories where name = 'Sub-14'
          order by spare`,
    );

    expect([...modalities]).toEqual([
      { spare: false, code: 'jumps' },
      { spare: true, code: null },
    ]);
    expect([...categories]).toEqual([
      { spare: false, code: 'u14' },
      { spare: true, code: null },
    ]);
  });

  it('codes the row at the seeded level when two active ones share a default name', async () => {
    const rows = await run(
      sql`select id = ${looseModality} as loose, code from modalities where name = 'Arremessos'
          order by loose`,
    );

    expect([...rows]).toEqual([
      { loose: false, code: 'throws' },
      { loose: true, code: null },
    ]);
  });
});

describe('S1 catalogue schema', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  let modalityId: string;
  let categoryId: string;
  let disciplineId: string;

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
    const { id, run } = queries(connection);
    modalityId = await id(
      sql`insert into modalities (name, code) values ('Corrida', 'running') returning id`,
    );
    categoryId = await id(
      sql`insert into categories (name, position, code) values ('Sub-16', 1, 'u16') returning id`,
    );
    disciplineId = await id(
      sql`insert into disciplines (modality_id, name, measurement, better, code)
          values (${modalityId}, '75 m', 'time', 'lower', 'sprint_75') returning id`,
    );
    await run(
      sql`insert into category_disciplines (category_id, sex, discipline_id)
          values (${categoryId}, 'female', ${disciplineId})`,
    );
  });
  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  const run = (query: ReturnType<typeof sql>) => connection.db.execute(query);
  const discipline = (
    measurement: string,
    kind: string,
    extra: { distanceM?: number; code?: string } = {},
  ) =>
    run(
      sql`insert into disciplines (modality_id, name, measurement, better, kind, distance_m, code)
          values (${modalityId}, 'X', ${measurement}, 'higher', ${kind},
                  ${extra.distanceM ?? null}, ${extra.code ?? null})`,
    );
  const programme = (category: string, sex: string | null, disciplineRef: string) =>
    run(
      sql`insert into category_disciplines (category_id, sex, discipline_id)
          values (${category}, ${sex}, ${disciplineRef})`,
    );

  it('creates discipline_kind with the agreed values', async () => {
    const rows = await run(
      sql`select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
          where t.typname = 'discipline_kind' order by e.enumsortorder`,
    );

    expect(rows.map((row) => row.enumlabel)).toEqual(['individual', 'relay', 'combined']);
  });

  it('defaults a new discipline to an individual, unofficial one without wind', async () => {
    const rows = await run(
      sql`select kind, wind_measured, official, distance_m from disciplines
          where id = ${disciplineId}`,
    );

    expect([...rows]).toEqual([
      { kind: 'individual', wind_measured: false, official: false, distance_m: null },
    ]);
  });

  it.each([
    ['combined', 'points'],
    ['individual', 'time'],
    ['individual', 'distance'],
    ['relay', 'time'],
  ])('accepts a %s discipline measured in %s', async (kind, measurement) => {
    await expect(discipline(measurement, kind, { distanceM: 1 })).resolves.toBeDefined();
  });

  it.each([
    ['combined measured in time', () => discipline('time', 'combined')],
    ['individual measured in points', () => discipline('points', 'individual')],
    ['relay measured in points', () => discipline('points', 'relay')],
    ['a distance of zero', () => discipline('time', 'individual', { distanceM: 0 })],
    ['a negative distance', () => discipline('time', 'individual', { distanceM: -100 })],
  ])('rejects %s with a check violation', async (_label, insert) => {
    expect(await rejection(insert())).toContain('23514');
  });

  it.each([
    [
      'two modalities with one code',
      () => run(sql`insert into modalities (name, code) values ('Y', 'running')`),
    ],
    [
      'two categories with one code',
      () => run(sql`insert into categories (name, position, code) values ('Y', 9, 'u16')`),
    ],
    [
      'two disciplines with one code',
      () => discipline('time', 'individual', { code: 'sprint_75' }),
    ],
    ['a repeated programme row', () => programme(categoryId, 'female', disciplineId)],
  ])('rejects %s with a unique violation', async (_label, insert) => {
    expect(await rejection(insert())).toContain('23505');
  });

  it('keeps the same discipline in the programme of the other sex', async () => {
    await expect(programme(categoryId, 'male', disciplineId)).resolves.toBeDefined();
  });

  it.each([
    ['an unknown category', '23503', () => programme(UNKNOWN, 'female', disciplineId)],
    ['an unknown discipline', '23503', () => programme(categoryId, 'female', UNKNOWN)],
    ['a programme row without sex', '23502', () => programme(categoryId, null, disciplineId)],
    [
      'deleting a category that has a programme',
      '23503',
      () => run(sql`delete from categories where id = ${categoryId}`),
    ],
    [
      'deleting a discipline that is in a programme',
      '23503',
      () => run(sql`delete from disciplines where id = ${disciplineId}`),
    ],
  ])('rejects %s', async (_label, code, statement) => {
    expect(await rejection(statement())).toContain(code);
  });
});

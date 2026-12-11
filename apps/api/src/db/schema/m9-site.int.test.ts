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
/** Journal entries that existed before the M9 site migration (0000..0012). */
const BEFORE_M9 = 13;
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const PARTNER_KINDS = [
  'realization',
  'sponsor',
  'partner',
  'supervision',
  'timing',
  'insurance',
] as const;

const M9_TABLES = ['site_settings', 'site_races', 'site_partners'] as const;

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
          values (${await newPerson()}, ${`site-user-${++counter}@example.com`}) returning id`,
    );
  const newFile = (kind: string, bucket = 'private') =>
    id(
      sql`insert into files (storage_key, bucket, original_name, mime_type, size_bytes, kind)
          values (${`files/${crypto.randomUUID()}`}, ${bucket}, 'photo.jpg', 'image/jpeg', 100,
                  ${kind}) returning id`,
    );
  const newPost = async (authorUserId: string) =>
    id(
      sql`insert into posts (type, title, body, author_user_id)
          values ('news', ${`Post ${++counter}`}, 'Body text', ${authorUserId}) returning id`,
    );

  return { run, id, newUser, newFile, newPost };
};

describe('M9 site migration on a database with existing posts and post images', () => {
  let container: StartedPostgreSqlContainer;
  let connection: DbConnection;
  let existingPostImageId: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    const url = container.getConnectionUri();
    const workDir = await mkdtemp(join(tmpdir(), 'pre-m9-site-migrations-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, BEFORE_M9);
    await writeFile(journalPath, JSON.stringify(journal));

    connection = createDb(url);
    await migrate(connection.db, { migrationsFolder: workDir });
    await rm(workDir, { recursive: true, force: true });

    const { newUser, newFile, newPost, id } = builders(connection);
    const authorId = await newUser();
    const postId = await newPost(authorId);
    const fileId = await newFile('post_image');
    existingPostImageId = await id(
      sql`insert into post_images (post_id, file_id, position)
          values (${postId}, ${fileId}, 0) returning id`,
    );

    await runMigrations(url);
  }, 120_000);

  afterAll(async () => {
    await connection.close();
    await container.stop();
  });

  const run = (query: Query) => connection.db.execute(query);

  it('keeps existing posts and post images with public_file_id null', async () => {
    const rows = await run(
      sql`select id, public_file_id from post_images where id = ${existingPostImageId}`,
    );
    expect(rows).toEqual([{ id: existingPostImageId, public_file_id: null }]);
  });

  it('creates empty site_settings, site_races and site_partners tables', async () => {
    for (const table of M9_TABLES) {
      const rows = await run(sql`select count(*)::int as n from ${sql.identifier(table)}`);
      expect(rows[0], table).toEqual({ n: 0 });
    }
  });
});

describe('M9 site schema', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  let db: ReturnType<typeof builders>;
  let userId: string;
  let postId: string;

  const run = (query: Query) => connection.db.execute(query);

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
    db = builders(connection);
    userId = await db.newUser();
    postId = await db.newPost(userId);
  }, 120_000);

  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  it('defines the site_partner_kind enum with all six kinds in spec order', async () => {
    const rows = await run(
      sql`select e.enumlabel as label
          from pg_type t
          join pg_enum e on e.enumtypid = t.oid
          where t.typname = 'site_partner_kind'
          order by e.enumsortorder`,
    );
    expect(rows.map((r) => r.label)).toEqual([...PARTNER_KINDS]);
  });

  describe('site_settings', () => {
    it('accepts the single row (id = 1) with default switches on, sample_content false and empty about_numbers', async () => {
      const rows = await run(
        sql`insert into site_settings (id, active_circuit_year)
            values (1, 2026)
            returning id, active_circuit_year, about_numbers,
                      show_races, show_about, show_partners, show_news, show_events,
                      sample_content, hero_image_file_id, about_image_file_id`,
      );
      expect(rows[0]).toEqual({
        id: 1,
        active_circuit_year: 2026,
        about_numbers: [],
        show_races: true,
        show_about: true,
        show_partners: true,
        show_news: true,
        show_events: true,
        sample_content: false,
        hero_image_file_id: null,
        about_image_file_id: null,
      });
    });

    it('rejects any row with id <> 1', async () => {
      const err = await violation(
        run(sql`insert into site_settings (id, active_circuit_year) values (2, 2026)`),
      );
      expect(err).toEqual({ code: '23514', constraint: 'site_settings_single_row' });
    });

    it('rejects active_circuit_year outside 2000..2100', async () => {
      const tooLow = await violation(
        run(sql`update site_settings set active_circuit_year = 1999 where id = 1`),
      );
      expect(tooLow).toEqual({
        code: '23514',
        constraint: 'site_settings_active_circuit_year_range',
      });

      const tooHigh = await violation(
        run(sql`update site_settings set active_circuit_year = 2101 where id = 1`),
      );
      expect(tooHigh).toEqual({
        code: '23514',
        constraint: 'site_settings_active_circuit_year_range',
      });
    });

    it('rejects about_text longer than 2000 characters', async () => {
      const okText = 'a'.repeat(2000);
      await run(sql`update site_settings set about_text = ${okText} where id = 1`);

      const err = await violation(
        run(sql`update site_settings set about_text = ${'a'.repeat(2001)} where id = 1`),
      );
      expect(err).toEqual({ code: '23514', constraint: 'site_settings_about_text_length' });
    });

    it('accepts up to 4 items in about_numbers and rejects 5 items or non-array jsonb', async () => {
      const four = JSON.stringify([
        { label: 'Anos', value: '17' },
        { label: 'Atletas', value: '200+' },
        { label: 'Etapas', value: '4' },
        { label: 'Cidade', value: 'Rio Verde' },
      ]);
      await run(sql`update site_settings set about_numbers = ${four}::jsonb where id = 1`);

      const five = JSON.stringify([
        { label: '1', value: '1' },
        { label: '2', value: '2' },
        { label: '3', value: '3' },
        { label: '4', value: '4' },
        { label: '5', value: '5' },
      ]);
      const tooMany = await violation(
        run(sql`update site_settings set about_numbers = ${five}::jsonb where id = 1`),
      );
      expect(tooMany).toEqual({ code: '23514', constraint: 'site_settings_about_numbers_max_4' });

      const notArray = await violation(
        run(sql`update site_settings set about_numbers = '{"label":"x"}'::jsonb where id = 1`),
      );
      expect(notArray).toEqual({
        code: '23514',
        constraint: 'site_settings_about_numbers_max_4',
      });
    });

    it('enforces foreign keys on hero_image_file_id and about_image_file_id', async () => {
      const heroErr = await violation(
        run(sql`update site_settings set hero_image_file_id = ${UNKNOWN} where id = 1`),
      );
      expect(heroErr.code).toBe('23503');

      const aboutErr = await violation(
        run(sql`update site_settings set about_image_file_id = ${UNKNOWN} where id = 1`),
      );
      expect(aboutErr.code).toBe('23503');

      const heroFile = await db.newFile('site_image', 'public');
      const aboutFile = await db.newFile('site_image', 'public');
      await run(
        sql`update site_settings
            set hero_image_file_id = ${heroFile}, about_image_file_id = ${aboutFile}
            where id = 1`,
      );
    });
  });

  describe('site_races', () => {
    it('inserts a race with default is_sample = false and nullable optional columns', async () => {
      const rows = await run(
        sql`insert into site_races (circuit_year, title, race_date, city)
            values (2026, '1ª Etapa', '2026-04-05', 'Rio Verde')
            returning circuit_year, title, race_date, city, place,
                      image_file_id, registration_url, note, is_sample`,
      );
      expect(rows[0]).toEqual({
        circuit_year: 2026,
        title: '1ª Etapa',
        race_date: '2026-04-05',
        city: 'Rio Verde',
        place: null,
        image_file_id: null,
        registration_url: null,
        note: null,
        is_sample: false,
      });
    });

    it('rejects circuit_year outside 2000..2100', async () => {
      const err = await violation(
        run(
          sql`insert into site_races (circuit_year, title, race_date, city)
              values (1999, 'Antiga', '1999-04-05', 'Rio Verde')`,
        ),
      );
      expect(err).toEqual({ code: '23514', constraint: 'site_races_circuit_year_range' });
    });

    it('enforces foreign key on image_file_id', async () => {
      const err = await violation(
        run(
          sql`insert into site_races (circuit_year, title, race_date, city, image_file_id)
              values (2026, '2ª Etapa', '2026-06-05', 'Rio Verde', ${UNKNOWN})`,
        ),
      );
      expect(err.code).toBe('23503');
    });

    it('has the (circuit_year, race_date) index', async () => {
      const rows = await run(
        sql`select indexname, indexdef
            from pg_indexes
            where tablename = 'site_races'
              and indexdef like '%(circuit_year, race_date)%'`,
      );
      expect(rows.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('site_partners', () => {
    it('inserts a partner with defaults active = true, is_sample = false and nullable logo/link', async () => {
      const rows = await run(
        sql`insert into site_partners (kind, name, position)
            values ('realization', 'Escolinha JP', 0)
            returning kind, name, logo_file_id, link_url, position, active, is_sample`,
      );
      expect(rows[0]).toEqual({
        kind: 'realization',
        name: 'Escolinha JP',
        logo_file_id: null,
        link_url: null,
        position: 0,
        active: true,
        is_sample: false,
      });
    });

    it('rejects negative position', async () => {
      const err = await violation(
        run(
          sql`insert into site_partners (kind, name, position)
              values ('sponsor', 'Sponsor Neg', -1)`,
        ),
      );
      expect(err).toEqual({ code: '23514', constraint: 'site_partners_position_non_negative' });
    });

    it('rejects duplicate (kind, position) and allows same position in a different kind', async () => {
      await run(
        sql`insert into site_partners (kind, name, position)
            values ('sponsor', 'Sponsor A', 0)`,
      );

      const dup = await violation(
        run(
          sql`insert into site_partners (kind, name, position)
              values ('sponsor', 'Sponsor B', 0)`,
        ),
      );
      expect(dup).toEqual({ code: '23505', constraint: 'site_partners_kind_position_unique' });

      await run(
        sql`insert into site_partners (kind, name, position)
            values ('partner', 'Partner A', 0)`,
      );
    });

    it('allows swapping positions of two partners of the same kind in one transaction (deferred unique)', async () => {
      const firstId = await db.id(
        sql`insert into site_partners (kind, name, position)
            values ('timing', 'Timing 1', 0) returning id`,
      );
      const secondId = await db.id(
        sql`insert into site_partners (kind, name, position)
            values ('timing', 'Timing 2', 1) returning id`,
      );

      await connection.db.transaction(async (tx) => {
        await tx.execute(sql`update site_partners set position = 1 where id = ${firstId}`);
        await tx.execute(sql`update site_partners set position = 0 where id = ${secondId}`);
      });

      const rows = await run(
        sql`select id, position from site_partners
            where kind = 'timing' order by position asc`,
      );
      expect(rows).toEqual([
        { id: secondId, position: 0 },
        { id: firstId, position: 1 },
      ]);
    });

    it('enforces foreign key on logo_file_id', async () => {
      const err = await violation(
        run(
          sql`insert into site_partners (kind, name, position, logo_file_id)
              values ('insurance', 'Seguradora', 0, ${UNKNOWN})`,
        ),
      );
      expect(err.code).toBe('23503');
    });

    it('has the (kind, position) index', async () => {
      const rows = await run(
        sql`select indexname, indexdef
            from pg_indexes
            where tablename = 'site_partners'
              and (indexdef like '%(kind, "position")%' or indexdef like '%(kind, position)%')`,
      );
      expect(rows.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('post_images.public_file_id', () => {
    it('allows multiple rows with null public_file_id', async () => {
      const file1 = await db.newFile('post_image');
      const file2 = await db.newFile('post_image');

      await run(
        sql`insert into post_images (post_id, file_id, position)
            values (${postId}, ${file1}, 0), (${postId}, ${file2}, 1)`,
      );
    });

    it('enforces uniqueness on non-null public_file_id', async () => {
      const priv1 = await db.newFile('post_image');
      const priv2 = await db.newFile('post_image');
      const pubFile = await db.newFile('site_image', 'public');

      await run(
        sql`insert into post_images (post_id, file_id, public_file_id, position)
            values (${postId}, ${priv1}, ${pubFile}, 2)`,
      );

      const dup = await violation(
        run(
          sql`insert into post_images (post_id, file_id, public_file_id, position)
              values (${postId}, ${priv2}, ${pubFile}, 3)`,
        ),
      );
      expect(dup).toEqual({ code: '23505', constraint: 'post_images_public_file_id_unique' });
    });

    it('enforces foreign key on public_file_id', async () => {
      const priv = await db.newFile('post_image');
      const err = await violation(
        run(
          sql`insert into post_images (post_id, file_id, public_file_id, position)
              values (${postId}, ${priv}, ${UNKNOWN}, 4)`,
        ),
      );
      expect(err.code).toBe('23503');
    });
  });
});

describe('M9 site_settings seed', () => {
  let database: TestDatabase;
  let connection: DbConnection;

  const run = (query: Query) => connection.db.execute(query);

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
  }, 120_000);

  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  it('seeds the single site_settings row with active_circuit_year in Rio Verde and all five switches on', async () => {
    // 2027-01-01T01:30:00Z is 2026-12-31 22:30 in Rio Verde (America/Sao_Paulo, UTC-3).
    await runSeed(database.url, { now: () => new Date('2027-01-01T01:30:00Z') });

    const rows = await run(
      sql`select id, active_circuit_year, show_races, show_about, show_partners,
                 show_news, show_events, sample_content, about_numbers
          from site_settings`,
    );
    expect(rows).toEqual([
      {
        id: 1,
        active_circuit_year: 2026,
        show_races: true,
        show_about: true,
        show_partners: true,
        show_news: true,
        show_events: true,
        sample_content: false,
        about_numbers: [],
      },
    ]);
  });

  it('is idempotent and never overwrites an edited site_settings row', async () => {
    await run(
      sql`update site_settings
          set active_circuit_year = 2028, show_events = false, hero_headline = 'Circuito 2028'
          where id = 1`,
    );

    await runSeed(database.url, { now: () => new Date('2027-06-15T12:00:00Z') });

    const rows = await run(
      sql`select active_circuit_year, show_events, hero_headline from site_settings where id = 1`,
    );
    expect(rows).toEqual([
      {
        active_circuit_year: 2028,
        show_events: false,
        hero_headline: 'Circuito 2028',
      },
    ]);
  });
});

import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPETITION_LEVELS } from '@escolinha/shared';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createDb, type DbConnection } from '../client.js';
import { runMigrations } from '../migrate.js';

const drizzleFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url));
/** Journal entries that existed before the S2 events migration. */
const BEFORE_S2 = 7;
const UNKNOWN = '99999999-9999-4999-8999-999999999999';
const NOW = '2026-12-07T21:00:00Z';
const STARTS = '2026-12-12T11:00:00Z';
const ENDS = '2026-12-12T13:00:00Z';

const S2_TABLES = [
  'events',
  'event_categories',
  'event_participations',
  'participation_disciplines',
  'travel_authorizations',
  'event_views',
  'calendar_feed_tokens',
] as const;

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
  const newFile = (kind: string) =>
    id(
      sql`insert into files (storage_key, bucket, original_name, mime_type, size_bytes, kind)
          values (${`files/${crypto.randomUUID()}`}, 'private', 'a.pdf', 'application/pdf', 10,
                  ${kind}) returning id`,
    );

  return { run, id, newUser, newAthlete, newFile };
};

describe('S2 events migration on a database with existing rows', () => {
  let container: StartedPostgreSqlContainer;
  let connection: DbConnection;
  let athleteId: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    const url = container.getConnectionUri();
    const workDir = await mkdtemp(join(tmpdir(), 'pre-s2-migrations-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, BEFORE_S2);
    await writeFile(journalPath, JSON.stringify(journal));

    connection = createDb(url);
    await migrate(connection.db, { migrationsFolder: workDir });
    await rm(workDir, { recursive: true, force: true });
    const { run, newAthlete, newFile } = builders(connection);
    athleteId = await newAthlete();
    await newFile('training_pdf');
    await run(sql`insert into foundation_settings (id, name) values (1, 'Fundação')`);

    await runMigrations(url);
  }, 120_000);
  afterAll(async () => {
    await connection.close();
    await container.stop();
  });

  const run = (query: Query) => connection.db.execute(query);

  it('keeps the athlete, with no CBAt data', async () => {
    const rows = await run(
      sql`select id, cbat_number, cbat_inscription_valid_until, sus_card_number from athletes`,
    );

    expect([...rows]).toEqual([
      {
        id: athleteId,
        cbat_number: null,
        cbat_inscription_valid_until: null,
        sus_card_number: null,
      },
    ]);
  });

  it('keeps the foundation settings, with no club settings', async () => {
    const rows = await run(
      sql`select name, cbat_club_code, cbat_club_acronym, travel_authorization_template_file_id
          from foundation_settings`,
    );

    expect([...rows]).toEqual([
      {
        name: 'Fundação',
        cbat_club_code: null,
        cbat_club_acronym: null,
        travel_authorization_template_file_id: null,
      },
    ]);
  });

  it('keeps the files and takes the new file kinds once the migration has committed', async () => {
    const { newFile } = builders(connection);

    await newFile('event_authorization_template');
    await newFile('travel_authorization');

    const rows = await run(sql`select count(*)::int as n from files`);
    expect(rows[0]).toEqual({ n: 3 });
  });

  it('backfills no event data', async () => {
    for (const table of S2_TABLES) {
      const rows = await run(sql`select count(*)::int as n from ${sql.identifier(table)}`);
      expect(rows[0], table).toEqual({ n: 0 });
    }
  });
});

describe('S2 events schema', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  let db: ReturnType<typeof builders>;

  let userId: string;
  let athleteId: string;
  let eventId: string;
  let participationId: string;
  let categoryId: string;
  let disciplineId: string;
  let templateFileId: string;
  let authorizationFileId: string;

  const run = (query: Query) => connection.db.execute(query);

  const event = (
    values: {
      type?: string;
      access?: string;
      startsAt?: string;
      endsAt?: string;
      level?: string;
      organizerName?: string;
      showOnWebsite?: boolean;
      templateFileId?: string;
      cancelledAt?: string;
      cancelledBy?: string;
      cancelReason?: string;
    } = {},
  ) =>
    run(
      sql`insert into events (title, type, access, starts_at, ends_at, level, organizer_name,
                              show_on_website, authorization_template_file_id, cancelled_at,
                              cancelled_by, cancel_reason, created_by)
          values ('Festival', ${values.type ?? 'meeting'}, ${values.access ?? 'exclusive'},
                  ${values.startsAt ?? STARTS}, ${values.endsAt ?? ENDS}, ${values.level ?? null},
                  ${values.organizerName ?? null}, ${values.showOnWebsite ?? false},
                  ${values.templateFileId ?? null}, ${values.cancelledAt ?? null},
                  ${values.cancelledBy ?? null}, ${values.cancelReason ?? null}, ${userId})
          returning id`,
    );
  const newEvent = async () => String((await event())[0]!.id);

  const participation = (
    target: string,
    athlete: string,
    values: { rsvpBy?: string; rsvpAt?: string } = {},
  ) =>
    run(
      sql`insert into event_participations (event_id, athlete_id, origin, rsvp_by, rsvp_at,
                                            added_by)
          values (${target}, ${athlete}, 'convoked', ${values.rsvpBy ?? null},
                  ${values.rsvpAt ?? null}, ${userId})
          returning id`,
    );
  const newParticipation = async () =>
    String((await participation(await newEvent(), await db.newAthlete()))[0]!.id);

  const authorization = async (
    values: {
      participationId?: string;
      version?: number;
      fileId?: string;
      status?: string;
      reviewedBy?: boolean;
      reviewedAt?: boolean;
      reviewNote?: string;
    } = {},
  ) => {
    const target = values.participationId ?? (await newParticipation());
    const file = values.fileId ?? (await db.newFile('travel_authorization'));
    const status = values.status === undefined ? sql`default` : sql`${values.status}`;
    return run(
      sql`insert into travel_authorizations (participation_id, version, file_id, status,
                                             uploaded_by, reviewed_by, reviewed_at, review_note)
          values (${target}, ${values.version ?? 1}, ${file}, ${status}, ${userId},
                  ${values.reviewedBy ? userId : null}, ${values.reviewedAt ? NOW : null},
                  ${values.reviewNote ?? null})
          returning id`,
    );
  };

  const token = (user: string, hash: string) =>
    run(sql`insert into calendar_feed_tokens (user_id, token_hash) values (${user}, ${hash})`);
  const setCbat = async (column: 'cbat_number' | 'sus_card_number', value: string | null) =>
    run(
      sql`update athletes set ${sql.identifier(column)} = ${value}
          where id = ${await db.newAthlete()}`,
    );

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
    db = builders(connection);
    userId = await db.newUser();
    athleteId = await db.newAthlete();
    templateFileId = await db.newFile('event_authorization_template');
    authorizationFileId = await db.newFile('travel_authorization');
    eventId = String((await event({ templateFileId }))[0]!.id);
    participationId = String((await participation(eventId, athleteId))[0]!.id);
    categoryId = await db.id(
      sql`insert into categories (name, position) values ('Sub-16', 1) returning id`,
    );
    const modalityId = await db.id(
      sql`insert into modalities (name) values ('Corrida') returning id`,
    );
    disciplineId = await db.id(
      sql`insert into disciplines (modality_id, name, measurement, better)
          values (${modalityId}, '75 m', 'time', 'lower') returning id`,
    );
    await run(
      sql`insert into event_categories (event_id, category_id)
          values (${eventId}, ${categoryId})`,
    );
    await run(
      sql`insert into participation_disciplines (participation_id, discipline_id)
          values (${participationId}, ${disciplineId})`,
    );
    await authorization({ participationId, fileId: authorizationFileId });
    await run(sql`insert into event_views (user_id, event_id) values (${userId}, ${eventId})`);
    await token(userId, 'a'.repeat(64));
    await run(sql`update athletes set cbat_number = '123456' where id = ${athleteId}`);
  }, 120_000);
  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  describe('CHECK constraints', () => {
    const cases: [string, string, () => Promise<unknown>][] = [
      [
        'an event that ends when it starts',
        'events_ends_after_starts',
        () => event({ endsAt: STARTS }),
      ],
      [
        'an event that ends before it starts',
        'events_ends_after_starts',
        () => event({ startsAt: ENDS, endsAt: STARTS }),
      ],
      ['only cancelled_at', 'events_cancel_columns_together', () => event({ cancelledAt: NOW })],
      ['only cancelled_by', 'events_cancel_columns_together', () => event({ cancelledBy: userId })],
      [
        'only cancel_reason',
        'events_cancel_columns_together',
        () => event({ cancelReason: 'Chuva' }),
      ],
      [
        'a cancellation without a reason',
        'events_cancel_columns_together',
        () => event({ cancelledAt: NOW, cancelledBy: userId }),
      ],
      [
        'a cancellation without an author',
        'events_cancel_columns_together',
        () => event({ cancelledAt: NOW, cancelReason: 'Chuva' }),
      ],
      [
        'a cancellation without a time',
        'events_cancel_columns_together',
        () => event({ cancelledBy: userId, cancelReason: 'Chuva' }),
      ],
      [
        'a level on a meeting',
        'events_competition_fields_only_for_competitions',
        () => event({ level: 'state' }),
      ],
      [
        'an organizer on a meeting',
        'events_competition_fields_only_for_competitions',
        () => event({ organizerName: 'FGAt' }),
      ],
      [
        'a level and an organizer on a social event',
        'events_competition_fields_only_for_competitions',
        () => event({ type: 'social', level: 'state', organizerName: 'FGAt' }),
      ],
      [
        'an exclusive event on the website',
        'events_website_requires_open_event',
        () => event({ showOnWebsite: true }),
      ],
      [
        'rsvp_by without rsvp_at',
        'event_participations_rsvp_pair',
        async () => participation(await newEvent(), athleteId, { rsvpBy: userId }),
      ],
      [
        'rsvp_at without rsvp_by',
        'event_participations_rsvp_pair',
        async () => participation(await newEvent(), athleteId, { rsvpAt: NOW }),
      ],
      [
        'a pending authorization with a reviewer and a review time',
        'travel_authorizations_reviewed_columns',
        () => authorization({ reviewedBy: true, reviewedAt: true }),
      ],
      [
        'a pending authorization with only a reviewer',
        'travel_authorizations_reviewed_columns',
        () => authorization({ reviewedBy: true }),
      ],
      [
        'a pending authorization with only a review time',
        'travel_authorizations_reviewed_columns',
        () => authorization({ reviewedAt: true }),
      ],
      [
        'an approved authorization with no review columns',
        'travel_authorizations_reviewed_columns',
        () => authorization({ status: 'approved' }),
      ],
      [
        'an approved authorization without a review time',
        'travel_authorizations_reviewed_columns',
        () => authorization({ status: 'approved', reviewedBy: true }),
      ],
      [
        'an approved authorization without a reviewer',
        'travel_authorizations_reviewed_columns',
        () => authorization({ status: 'approved', reviewedAt: true }),
      ],
      [
        'a resubmission request with no review columns',
        'travel_authorizations_reviewed_columns',
        () => authorization({ status: 'resubmit_requested', reviewNote: 'Sem assinatura' }),
      ],
      [
        'a resubmission request without a note',
        'travel_authorizations_resubmission_has_note',
        () => authorization({ status: 'resubmit_requested', reviewedBy: true, reviewedAt: true }),
      ],
      [
        'a SUS card number of 14 digits',
        'athletes_sus_card_number_digits',
        () => setCbat('sus_card_number', '1'.repeat(14)),
      ],
      [
        'a SUS card number with a letter',
        'athletes_sus_card_number_digits',
        () => setCbat('sus_card_number', `${'1'.repeat(14)}a`),
      ],
      [
        'a SUS card number with spaces',
        'athletes_sus_card_number_digits',
        () => setCbat('sus_card_number', '123 4567 8901 2'),
      ],
      [
        'an empty SUS card number',
        'athletes_sus_card_number_digits',
        () => setCbat('sus_card_number', ''),
      ],
    ];

    it.each(cases)('rejects %s (%s)', async (_label, constraint, statement) => {
      expect(await violation(statement())).toEqual({ code: '23514', constraint });
    });

    it.each([
      [
        'a cancelled event with its three columns',
        () => event({ cancelledAt: NOW, cancelledBy: userId, cancelReason: 'Chuva' }),
      ],
      [
        'a competition with level and organizer',
        () => event({ type: 'external_competition', level: 'school', organizerName: 'FGAt' }),
      ],
      ['a competition without them', () => event({ type: 'external_competition' })],
      ['an open event on the website', () => event({ access: 'open', showOnWebsite: true })],
      [
        'an answered participation',
        async () => participation(await newEvent(), athleteId, { rsvpBy: userId, rsvpAt: NOW }),
      ],
      [
        'an approved authorization without a note',
        () => authorization({ status: 'approved', reviewedBy: true, reviewedAt: true }),
      ],
      [
        'a resubmission request with a note',
        () =>
          authorization({
            status: 'resubmit_requested',
            reviewedBy: true,
            reviewedAt: true,
            reviewNote: 'Sem assinatura',
          }),
      ],
      ['a SUS card number of 15 digits', () => setCbat('sus_card_number', '7'.repeat(15))],
    ] as [string, () => Promise<unknown>][])('accepts %s', async (_label, statement) => {
      await expect(statement()).resolves.toBeDefined();
    });
  });

  describe('unique constraints and primary keys', () => {
    const cases: [string, string, () => Promise<unknown>][] = [
      [
        'one template file on two events',
        'events_authorization_template_file_id_unique',
        () => event({ templateFileId }),
      ],
      [
        'a category twice on one event',
        'event_categories_event_id_category_id_pk',
        () =>
          run(
            sql`insert into event_categories (event_id, category_id)
                values (${eventId}, ${categoryId})`,
          ),
      ],
      [
        'an athlete twice in one event',
        'event_participations_event_athlete_unique',
        () => participation(eventId, athleteId),
      ],
      [
        'a discipline twice on one participation',
        'participation_disciplines_participation_id_discipline_id_pk',
        () =>
          run(
            sql`insert into participation_disciplines (participation_id, discipline_id)
                values (${participationId}, ${disciplineId})`,
          ),
      ],
      [
        'a version twice on one participation',
        'travel_authorizations_participation_version_unique',
        () => authorization({ participationId }),
      ],
      [
        'one file on two authorizations',
        'travel_authorizations_file_id_unique',
        () => authorization({ fileId: authorizationFileId }),
      ],
      [
        'a second seen marker for one user and event',
        'event_views_user_id_event_id_pk',
        () => run(sql`insert into event_views (user_id, event_id) values (${userId}, ${eventId})`),
      ],
      [
        'a second feed token for one user',
        'calendar_feed_tokens_pkey',
        () => token(userId, 'b'.repeat(64)),
      ],
      [
        'one token hash for two users',
        'calendar_feed_tokens_token_hash_unique',
        async () => token(await db.newUser(), 'a'.repeat(64)),
      ],
      [
        'one CBAt number on two athletes',
        'athletes_cbat_number_unique',
        () => setCbat('cbat_number', '123456'),
      ],
      [
        'one default template file on two settings rows',
        'foundation_settings_travel_template_file_unique',
        async () => {
          const file = await db.newFile('event_authorization_template');
          // The table holds one row, so a second one needs that CHECK out of the way. The failed
          // insert rolls the whole transaction back.
          return connection.db.transaction(async (tx) => {
            await tx.execute(
              sql`alter table foundation_settings drop constraint foundation_settings_single_row`,
            );
            await tx.execute(
              sql`insert into foundation_settings (id, travel_authorization_template_file_id)
                  values (1, ${file}), (2, ${file})`,
            );
          });
        },
      ],
    ];

    it.each(cases)('rejects %s (%s)', async (_label, constraint, statement) => {
      expect(await violation(statement())).toEqual({ code: '23505', constraint });
    });

    it('lets many athletes have no CBAt number', async () => {
      await setCbat('cbat_number', null);
      await expect(setCbat('cbat_number', null)).resolves.toBeDefined();
    });

    it('numbers authorization versions per participation', async () => {
      await expect(authorization({ version: 1 })).resolves.toBeDefined();
    });
  });

  it('limits the lengths of the fixed-size columns', async () => {
    expect((await violation(setCbat('cbat_number', '1'.repeat(13)))).code).toBe('22001');
    expect((await violation(setCbat('sus_card_number', '1'.repeat(16)))).code).toBe('22001');
    expect((await violation(token(await db.newUser(), 'c'.repeat(65)))).code).toBe('22001');
  });

  const enumLabels = async (name: string) =>
    (
      await run(
        sql`select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
            where t.typname = ${name} order by e.enumsortorder`,
      )
    ).map((row) => row.enumlabel);

  it.each([
    [
      'event_type',
      [
        'external_competition',
        'foundation_event',
        'meeting',
        'uniform_delivery',
        'social',
        'other',
      ],
    ],
    ['event_access', ['open', 'exclusive']],
    ['rsvp', ['pending', 'yes', 'no']],
    ['participation_origin', ['convoked', 'joined']],
    ['competition_level', [...COMPETITION_LEVELS]],
    [
      'file_kind',
      [
        'enrollment_document',
        'athlete_document',
        'athlete_photo',
        'site_image',
        'training_pdf',
        'attendance_justification',
        'event_authorization_template',
        'travel_authorization',
        // Added by the M8 feed migration (M8-D6).
        'post_image',
      ],
    ],
  ])('defines %s with the agreed values', async (name, labels) => {
    expect(await enumLabels(name)).toEqual(labels);
  });

  /** `name type`, `?` when nullable, `= default` when there is one. */
  const columns = async (table: string, only?: string[]) =>
    (
      await run(
        sql`select a.attname as name, format_type(a.atttypid, a.atttypmod) as type,
                   a.attnotnull as required, pg_get_expr(d.adbin, d.adrelid) as fallback
            from pg_attribute a
            left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
            where a.attrelid = ${table}::regclass and a.attnum > 0 and not a.attisdropped
            order by a.attnum`,
      )
    )
      .filter((row) => !only || only.includes(String(row.name)))
      .map(
        (row) =>
          `${String(row.name)} ${String(row.type)}${row.required ? '' : '?'}` +
          (row.fallback ? ` = ${row.fallback as string}` : ''),
      );

  const TIMESTAMP = 'timestamp with time zone';

  it.each([
    [
      'events',
      [
        'id uuid = gen_random_uuid()',
        'title character varying',
        'type event_type',
        "access event_access = 'exclusive'::event_access",
        `starts_at ${TIMESTAMP}`,
        `ends_at ${TIMESTAMP}`,
        'location_text character varying?',
        'city character varying?',
        'state character(2)?',
        'level competition_level?',
        'organizer_name character varying?',
        'description text?',
        'info_url character varying?',
        'results_url character varying?',
        'show_on_website boolean = false',
        'counts_for_attendance boolean = false',
        'requires_travel_authorization boolean = false',
        'authorization_template_file_id uuid?',
        `cancelled_at ${TIMESTAMP}?`,
        'cancelled_by uuid?',
        'cancel_reason text?',
        'created_by uuid',
        `created_at ${TIMESTAMP} = now()`,
        `updated_at ${TIMESTAMP} = now()`,
      ],
    ],
    ['event_categories', ['event_id uuid', 'category_id uuid']],
    [
      'event_participations',
      [
        'id uuid = gen_random_uuid()',
        'event_id uuid',
        'athlete_id uuid',
        'origin participation_origin',
        "rsvp rsvp = 'pending'::rsvp",
        'rsvp_by uuid?',
        `rsvp_at ${TIMESTAMP}?`,
        'added_by uuid',
        `created_at ${TIMESTAMP} = now()`,
      ],
    ],
    ['participation_disciplines', ['participation_id uuid', 'discipline_id uuid']],
    [
      'travel_authorizations',
      [
        'id uuid = gen_random_uuid()',
        'participation_id uuid',
        'version integer',
        'file_id uuid',
        "status document_status = 'pending'::document_status",
        'uploaded_by uuid',
        `uploaded_at ${TIMESTAMP} = now()`,
        'reviewed_by uuid?',
        `reviewed_at ${TIMESTAMP}?`,
        'review_note text?',
      ],
    ],
    ['event_views', ['user_id uuid', 'event_id uuid', `seen_at ${TIMESTAMP} = now()`]],
    [
      'calendar_feed_tokens',
      ['user_id uuid', 'token_hash character(64)', `created_at ${TIMESTAMP} = now()`],
    ],
  ])('creates %s with the agreed columns', async (table, expected) => {
    expect(await columns(table)).toEqual(expected);
  });

  it.each([
    [
      'foundation_settings',
      [
        'cbat_club_code character varying?',
        'cbat_club_acronym character varying?',
        'travel_authorization_template_file_id uuid?',
      ],
    ],
    [
      'athletes',
      [
        'cbat_number character varying(12)?',
        'cbat_inscription_valid_until date?',
        'sus_card_number character varying(15)?',
      ],
    ],
  ])('adds the new columns to %s', async (table, expected) => {
    const names = expected.map((column) => column.split(' ')[0]!);
    expect(await columns(table, names)).toEqual(expected);
  });

  it.each([
    ['events', '(starts_at)'],
    ['event_participations', '(athlete_id)'],
  ])('indexes %s on %s', async (table, suffix) => {
    const rows = await run(sql`select indexdef from pg_indexes where tablename = ${table}`);

    expect(rows.some((row) => String(row.indexdef).endsWith(suffix))).toBe(true);
  });

  it('declares exactly the agreed foreign keys', async () => {
    const rows = await run(
      sql`select c.conrelid::regclass::text || '.' || a.attname || ' -> '
                   || c.confrelid::regclass::text as fk
          from pg_constraint c
          join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
          where c.contype = 'f'
            and (c.conrelid::regclass::text in (${sql.join(
              S2_TABLES.map((table) => sql`${table}`),
              sql`, `,
            )})
              or a.attname = 'travel_authorization_template_file_id')`,
    );

    expect(rows.map((row) => row.fk).sort()).toEqual([
      'calendar_feed_tokens.user_id -> users',
      'event_categories.category_id -> categories',
      'event_categories.event_id -> events',
      'event_participations.added_by -> users',
      'event_participations.athlete_id -> athletes',
      'event_participations.event_id -> events',
      'event_participations.rsvp_by -> users',
      'event_views.event_id -> events',
      'event_views.user_id -> users',
      'events.authorization_template_file_id -> files',
      'events.cancelled_by -> users',
      'events.created_by -> users',
      'foundation_settings.travel_authorization_template_file_id -> files',
      'participation_disciplines.discipline_id -> disciplines',
      'participation_disciplines.participation_id -> event_participations',
      'travel_authorizations.file_id -> files',
      'travel_authorizations.participation_id -> event_participations',
      'travel_authorizations.reviewed_by -> users',
      'travel_authorizations.uploaded_by -> users',
    ]);
  });

  it('has no cascading foreign key anywhere in the database', async () => {
    // `a` = NO ACTION, for both ON DELETE and ON UPDATE.
    const rows = await run(
      sql`select conname from pg_constraint
          where contype = 'f' and (confdeltype <> 'a' or confupdtype <> 'a')`,
    );

    expect([...rows]).toEqual([]);
  });

  it.each([
    ['an event with participations', () => sql`delete from events where id = ${eventId}`],
    [
      'a participation with an authorization',
      () => sql`delete from event_participations where id = ${participationId}`,
    ],
  ])('refuses to delete %s', async (_label, statement) => {
    expect((await violation(run(statement()))).code).toBe('23503');
  });

  it('leaves the event banner to M9', async () => {
    expect(await columns('events', ['banner_file_id'])).toEqual([]);
  });

  it('refuses an unknown event on a participation', async () => {
    expect((await violation(participation(UNKNOWN, athleteId))).code).toBe('23503');
  });
});

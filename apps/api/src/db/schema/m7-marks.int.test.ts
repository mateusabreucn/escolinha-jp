import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COMPETITION_LEVELS,
  MARK_AUTHORS,
  MARK_CONTEXTS,
  QUALIFICATION_KINDS,
  RESULT_PHASES,
  RESULT_STATUSES,
  TIMING_METHODS,
  TRAINING_MARK_REVIEW_ACTIONS,
} from '@escolinha/shared';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createDb, type DbConnection } from '../client.js';
import { runMigrations } from '../migrate.js';

const drizzleFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url));
/** Journal entries that existed before the S3 marks migration. */
const BEFORE_S3 = 8;
const UNKNOWN = '99999999-9999-4999-8999-999999999999';
const STARTS = '2026-12-12T11:00:00Z';
const ENDS = '2026-12-12T13:00:00Z';
const DAY = '2026-12-12';

const S3_TABLES = [
  'competition_results',
  'personal_marks',
  'training_mark_reviews',
  'athlete_record_highlights',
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
  const newDiscipline = async () => {
    const modality = await id(sql`insert into modalities (name) values ('Corrida') returning id`);
    return id(
      sql`insert into disciplines (modality_id, name, measurement, better)
          values (${modality}, ${`Prova ${++counter}`}, 'time', 'lower') returning id`,
    );
  };
  /** A training answered by one athlete: one item that records results, with one repetition. */
  const newAnswer = async (userId: string, athleteId: string) => {
    const coach = await id(
      sql`insert into coaches (user_id) values (${await newUser()}) returning id`,
    );
    const training = await id(
      sql`insert into trainings (coach_id, title, mode)
          values (${coach}, 'Tiros', 'prescribed') returning id`,
    );
    const block = await id(
      sql`insert into training_blocks (training_id, kind, position)
          values (${training}, 'main', 1) returning id`,
    );
    const item = await id(
      sql`insert into training_items (block_id, position, exercise, records_result,
                                      result_measurement)
          values (${block}, 1, '100 m', true, 'time') returning id`,
    );
    const assignment = await id(
      sql`insert into training_assignments (training_id, athlete_id, date)
          values (${training}, ${athleteId}, ${DAY}) returning id`,
    );
    const feedback = await id(
      sql`insert into training_feedbacks (assignment_id, athlete_id, completed, submitted_by)
          values (${assignment}, ${athleteId}, true, ${userId}) returning id`,
    );
    await run(
      sql`insert into training_item_results (feedback_id, item_id, set_number, result_text,
                                             result_value)
          values (${feedback}, ${item}, 1, '13"10', 13100)`,
    );
    return { block, item, feedback };
  };

  return { run, id, newUser, newAthlete, newDiscipline, newAnswer };
};

describe('S3 marks migration on a database with existing rows', () => {
  let container: StartedPostgreSqlContainer;
  let connection: DbConnection;
  let answer: { block: string; item: string; feedback: string };

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    const url = container.getConnectionUri();
    const workDir = await mkdtemp(join(tmpdir(), 'pre-s3-migrations-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, BEFORE_S3);
    await writeFile(journalPath, JSON.stringify(journal));

    connection = createDb(url);
    await migrate(connection.db, { migrationsFolder: workDir });
    await rm(workDir, { recursive: true, force: true });
    const { newUser, newAthlete, newAnswer } = builders(connection);
    answer = await newAnswer(await newUser(), await newAthlete());

    await runMigrations(url);
  }, 120_000);
  afterAll(async () => {
    await connection.close();
    await container.stop();
  });

  const run = (query: Query) => connection.db.execute(query);

  it('keeps the training item, with no discipline', async () => {
    const rows = await run(
      sql`select id, records_result, result_measurement, discipline_id from training_items`,
    );

    expect([...rows]).toEqual([
      {
        id: answer.item,
        records_result: true,
        result_measurement: 'time',
        discipline_id: null,
      },
    ]);
  });

  it('keeps the recorded repetition of the answer', async () => {
    const rows = await run(
      sql`select feedback_id, item_id, set_number, result_text, result_value
          from training_item_results`,
    );

    expect([...rows]).toEqual([
      {
        feedback_id: answer.feedback,
        item_id: answer.item,
        set_number: 1,
        result_text: '13"10',
        result_value: '13100',
      },
    ]);
  });

  it('backfills no marks', async () => {
    for (const table of S3_TABLES) {
      const rows = await run(sql`select count(*)::int as n from ${sql.identifier(table)}`);
      expect(rows[0], table).toEqual({ n: 0 });
    }
  });
});

describe('S3 marks schema', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  let db: ReturnType<typeof builders>;

  let userId: string;
  let athleteId: string;
  let disciplineId: string;
  let participationId: string;
  let answer: { block: string; item: string; feedback: string };

  const run = (query: Query) => connection.db.execute(query);

  const newParticipation = async () => {
    const event = await db.id(
      sql`insert into events (title, type, starts_at, ends_at, created_by)
          values ('Festival', 'external_competition', ${STARTS}, ${ENDS}, ${userId}) returning id`,
    );
    return db.id(
      sql`insert into event_participations (event_id, athlete_id, origin, added_by)
          values (${event}, ${athleteId}, 'convoked', ${userId}) returning id`,
    );
  };

  interface ResultValues {
    participationId?: string;
    disciplineId?: string;
    phase?: string;
    heatNumber?: number;
    lane?: number;
    bib?: string;
    position?: number | null;
    status?: string;
    markText?: string | null;
    markValue?: number | null;
    windMps?: number;
    dqRule?: string;
    points?: number;
    notes?: string;
  }

  /** A valid `ok` result with a mark, on a new participation, unless overridden. */
  const result = async (values: ResultValues = {}) => {
    const given = <T>(key: keyof ResultValues, fallback: T) =>
      key in values ? (values[key] as T) : fallback;
    const target = values.participationId ?? (await newParticipation());
    const status = values.status === undefined ? sql`default` : sql`${values.status}`;
    return run(
      sql`insert into competition_results (participation_id, discipline_id, phase, heat_number,
                                           lane, bib, position, status, mark_text, mark_value,
                                           wind_mps, dq_rule, points, notes, entered_as,
                                           created_by)
          values (${target}, ${values.disciplineId ?? disciplineId}, ${values.phase ?? 'final'},
                  ${values.heatNumber ?? null}, ${values.lane ?? null}, ${values.bib ?? null},
                  ${values.position ?? null}, ${status}, ${given('markText', '13"10')},
                  ${given('markValue', 13100)}, ${values.windMps ?? null},
                  ${values.dqRule ?? null}, ${values.points ?? null}, ${values.notes ?? null},
                  'staff', ${userId})
          returning id`,
    );
  };
  const noMark = { markText: null, markValue: null };

  interface PersonalValues {
    context?: string;
    markText?: string | null;
    markValue?: number | null;
    windMps?: number;
    competitionName?: string;
    level?: string;
    city?: string;
    state?: string;
    position?: number;
  }

  /** A valid training mark, unless overridden. */
  const personal = (values: PersonalValues = {}) => {
    const given = <T>(key: keyof PersonalValues, fallback: T) =>
      key in values ? (values[key] as T) : fallback;
    return run(
      sql`insert into personal_marks (athlete_id, discipline_id, date, context, mark_text,
                                      mark_value, wind_mps, competition_name, level, city, state,
                                      position, entered_as, created_by)
          values (${athleteId}, ${disciplineId}, ${DAY}, ${values.context ?? 'training'},
                  ${given('markText', '13"10')}, ${given('markValue', 13100)},
                  ${values.windMps ?? null}, ${values.competitionName ?? null},
                  ${values.level ?? null}, ${values.city ?? null}, ${values.state ?? null},
                  ${values.position ?? null}, 'family', ${userId})
          returning id`,
    );
  };
  const competitionData = { context: 'competition', competitionName: 'Jogos Escolares' };

  const review = (
    values: {
      setNumber?: number;
      action?: string;
      correctedText?: string;
      correctedValue?: number;
    } = {},
  ) =>
    run(
      sql`insert into training_mark_reviews (feedback_id, item_id, set_number, action,
                                             original_value, corrected_text, corrected_value,
                                             reason, reviewed_by)
          values (${answer.feedback}, ${answer.item}, ${values.setNumber ?? 1},
                  ${values.action ?? 'exclude'}, 13100, ${values.correctedText ?? null},
                  ${values.correctedValue ?? null}, 'Cronômetro errado', ${userId})
          returning feedback_id`,
    );

  const highlight = (athlete: string, discipline: string) =>
    run(
      sql`insert into athlete_record_highlights (athlete_id, discipline_id, position)
          values (${athlete}, ${discipline}, 1) returning athlete_id`,
    );

  const item = (position: number, recordsResult: boolean, discipline: string | null) =>
    run(
      sql`insert into training_items (block_id, position, exercise, records_result,
                                      result_measurement, discipline_id)
          values (${answer.block}, ${position}, 'Tiros', ${recordsResult},
                  ${recordsResult ? 'time' : null}, ${discipline})
          returning id`,
    );

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
    db = builders(connection);
    userId = await db.newUser();
    athleteId = await db.newAthlete();
    disciplineId = await db.newDiscipline();
    answer = await db.newAnswer(userId, athleteId);
    participationId = await newParticipation();
    await result({ participationId });
    await review();
    await highlight(athleteId, disciplineId);
  }, 120_000);
  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  describe('CHECK constraints', () => {
    const cases: [string, string, () => Promise<unknown>][] = [
      ['heat 0', 'competition_results_heat_number_range', () => result({ heatNumber: 0 })],
      ['heat 100', 'competition_results_heat_number_range', () => result({ heatNumber: 100 })],
      ['lane 0', 'competition_results_lane_range', () => result({ lane: 0 })],
      ['lane 21', 'competition_results_lane_range', () => result({ lane: 21 })],
      ['place 0', 'competition_results_position_range', () => result({ position: 0 })],
      ['place 1000', 'competition_results_position_range', () => result({ position: 1000 })],
      [
        'a mark value of 0',
        'competition_results_mark_value_positive',
        () => result({ markValue: 0 }),
      ],
      [
        'a negative mark value',
        'competition_results_mark_value_positive',
        () => result({ markValue: -1 }),
      ],
      [
        'a mark text without a value',
        'competition_results_mark_pair',
        () => result({ position: 1, markValue: null }),
      ],
      [
        'a mark value without a text',
        'competition_results_mark_pair',
        () => result({ markText: null }),
      ],
      [
        'a disqualification with only a mark text',
        'competition_results_mark_pair',
        () => result({ status: 'dq', markValue: null }),
      ],
      ['wind of 10', 'competition_results_wind_range', () => result({ windMps: 10 })],
      ['wind of -10', 'competition_results_wind_range', () => result({ windMps: -10 })],
      [
        'a rule number on an ok result',
        'competition_results_dq_rule_only_with_dq',
        () => result({ dqRule: 'TR16.8' }),
      ],
      [
        'a rule number on a no-show',
        'competition_results_dq_rule_only_with_dq',
        () => result({ ...noMark, status: 'dns', dqRule: 'TR16.8' }),
      ],
      ['negative points', 'competition_results_points_range', () => result({ points: -1 })],
      ['100000 points', 'competition_results_points_range', () => result({ points: 100_000 })],
      ...['dns', 'dnf', 'dq', 'nm'].map((status): [string, string, () => Promise<unknown>] => [
        `a mark on a ${status} result`,
        'competition_results_mark_only_when_ok',
        () => result({ status }),
      ]),
      [
        'an ok result with neither mark nor place',
        'competition_results_ok_needs_mark_or_position',
        () => result(noMark),
      ],
      [
        'a training mark with a competition name',
        'personal_marks_competition_name_by_context',
        () => personal({ competitionName: 'Jogos Escolares' }),
      ],
      [
        'a competition mark without a name',
        'personal_marks_competition_name_by_context',
        () => personal({ context: 'competition' }),
      ],
      [
        'a training mark with a level',
        'personal_marks_competition_fields_only_for_competitions',
        () => personal({ level: 'state' }),
      ],
      [
        'a training mark with a city',
        'personal_marks_competition_fields_only_for_competitions',
        () => personal({ city: 'Rio Verde' }),
      ],
      [
        'a training mark with a state',
        'personal_marks_competition_fields_only_for_competitions',
        () => personal({ state: 'GO' }),
      ],
      [
        'a training mark with a place',
        'personal_marks_competition_fields_only_for_competitions',
        () => personal({ position: 1 }),
      ],
      [
        'a personal mark value of 0',
        'personal_marks_mark_value_positive',
        () => personal({ markValue: 0 }),
      ],
      ['personal wind of 10', 'personal_marks_wind_range', () => personal({ windMps: 10 })],
      [
        'a personal place of 0',
        'personal_marks_position_range',
        () => personal({ ...competitionData, position: 0 }),
      ],
      [
        'a personal place of 1000',
        'personal_marks_position_range',
        () => personal({ ...competitionData, position: 1000 }),
      ],
      [
        'a correction without a mark',
        'training_mark_reviews_correction_by_action',
        () => review({ setNumber: 2, action: 'correct' }),
      ],
      [
        'a correction with only a text',
        'training_mark_reviews_correction_by_action',
        () => review({ setNumber: 2, action: 'correct', correctedText: '13"20' }),
      ],
      [
        'a correction with only a value',
        'training_mark_reviews_correction_by_action',
        () => review({ setNumber: 2, action: 'correct', correctedValue: 13200 }),
      ],
      [
        'an exclusion with a corrected mark',
        'training_mark_reviews_correction_by_action',
        () => review({ setNumber: 2, correctedText: '13"20', correctedValue: 13200 }),
      ],
      [
        'an exclusion with only a corrected text',
        'training_mark_reviews_correction_by_action',
        () => review({ setNumber: 2, correctedText: '13"20' }),
      ],
      [
        'an exclusion with only a corrected value',
        'training_mark_reviews_correction_by_action',
        () => review({ setNumber: 2, correctedValue: 13200 }),
      ],
      [
        'a discipline on an item that records nothing',
        'training_items_discipline_needs_recorded_result',
        () => item(2, false, disciplineId),
      ],
    ];

    it.each(cases)('rejects %s (%s)', async (_label, constraint, statement) => {
      expect(await violation(statement())).toEqual({ code: '23514', constraint });
    });

    it.each([
      ['an ok result with only a place', () => result({ ...noMark, position: 3 })],
      ['an ok result with a mark and a place', () => result({ position: 1 })],
      ...['dns', 'dnf', 'nm'].map((status): [string, () => Promise<unknown>] => [
        `a ${status} result without a mark`,
        () => result({ ...noMark, status }),
      ]),
      ['a disqualification without a rule number', () => result({ ...noMark, status: 'dq' })],
      [
        'a disqualification with its rule number',
        () => result({ ...noMark, status: 'dq', dqRule: 'TR16.8' }),
      ],
      [
        'the lowest values of every range',
        () => result({ heatNumber: 1, lane: 1, position: 1, windMps: -9.9, points: 0 }),
      ],
      [
        'the highest values of every range',
        () => result({ heatNumber: 99, lane: 20, position: 999, windMps: 9.9, points: 99_999 }),
      ],
      ['a training mark with wind', () => personal({ windMps: -9.9 })],
      ['a competition mark with only its name', () => personal(competitionData)],
      [
        'a competition mark with all its data',
        () =>
          personal({
            ...competitionData,
            level: 'school',
            city: 'Rio Verde',
            state: 'GO',
            position: 999,
          }),
      ],
      [
        'a correction with its mark',
        () =>
          review({
            setNumber: 3,
            action: 'correct',
            correctedText: '13"20',
            correctedValue: 13200,
          }),
      ],
      ['an item that records results without a discipline', () => item(3, true, null)],
      ['an item that records results with a discipline', () => item(4, true, disciplineId)],
      ['an item that records nothing and has no discipline', () => item(5, false, null)],
    ] as [string, () => Promise<unknown>][])('accepts %s', async (_label, statement) => {
      await expect(statement()).resolves.toBeDefined();
    });
  });

  describe('unique constraints and primary keys', () => {
    const cases: [string, string, () => Promise<unknown>][] = [
      [
        'a discipline and phase twice on one participation',
        'competition_results_participation_discipline_phase_unique',
        () => result({ participationId }),
      ],
      [
        'a second review of one repetition',
        'training_mark_reviews_feedback_id_item_id_set_number_pk',
        () => review(),
      ],
      [
        'a discipline highlighted twice by one athlete',
        'athlete_record_highlights_athlete_id_discipline_id_pk',
        () => highlight(athleteId, disciplineId),
      ],
    ];

    it.each(cases)('rejects %s (%s)', async (_label, constraint, statement) => {
      expect(await violation(statement())).toEqual({ code: '23505', constraint });
    });

    it('lets one participation have another phase or discipline', async () => {
      await expect(result({ participationId, phase: 'heat' })).resolves.toBeDefined();
      await expect(
        result({ participationId, disciplineId: await db.newDiscipline() }),
      ).resolves.toBeDefined();
    });
  });

  it('limits the lengths of the bounded columns', async () => {
    expect((await violation(result({ bib: '1'.repeat(11) }))).code).toBe('22001');
    expect(
      (await violation(result({ ...noMark, status: 'dq', dqRule: 'x'.repeat(21) }))).code,
    ).toBe('22001');
    expect((await violation(result({ notes: 'x'.repeat(501) }))).code).toBe('22001');
  });

  it.each([
    ['result_phase', RESULT_PHASES],
    ['result_status', RESULT_STATUSES],
    ['qualification_kind', QUALIFICATION_KINDS],
    ['timing_method', TIMING_METHODS],
    ['mark_context', MARK_CONTEXTS],
    ['mark_author', MARK_AUTHORS],
    ['training_mark_review_action', TRAINING_MARK_REVIEW_ACTIONS],
    ['competition_level', COMPETITION_LEVELS],
  ])('defines %s like the shared constants', async (name, values) => {
    const rows = await run(
      sql`select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
          where t.typname = ${name} order by e.enumsortorder`,
    );

    expect(rows.map((row) => row.enumlabel)).toEqual([...values]);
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
  const AUTHORSHIP = [
    'entered_as mark_author',
    'created_by uuid',
    `created_at ${TIMESTAMP} = now()`,
    'updated_by uuid?',
    `updated_at ${TIMESTAMP} = now()`,
  ];

  it.each([
    [
      'competition_results',
      [
        'id uuid = gen_random_uuid()',
        'participation_id uuid',
        'discipline_id uuid',
        'category_id uuid?',
        'phase result_phase',
        'heat_number integer?',
        'lane integer?',
        'bib character varying(10)?',
        'position integer?',
        "status result_status = 'ok'::result_status",
        'mark_text character varying?',
        'mark_value numeric?',
        'timing timing_method?',
        'wind_mps numeric(3,1)?',
        'dq_rule character varying(20)?',
        'qualification qualification_kind?',
        'points integer?',
        'attempts jsonb?',
        'notes character varying(500)?',
        ...AUTHORSHIP,
        // Added by DEV-255, so it comes after the authorship columns.
        'result_date date?',
      ],
    ],
    [
      'personal_marks',
      [
        'id uuid = gen_random_uuid()',
        'athlete_id uuid',
        'discipline_id uuid',
        'date date',
        'context mark_context',
        'mark_text character varying',
        'mark_value numeric',
        'timing timing_method?',
        'wind_mps numeric(3,1)?',
        'competition_name character varying?',
        'level competition_level?',
        'city character varying?',
        'state character(2)?',
        'position integer?',
        'notes text?',
        ...AUTHORSHIP,
      ],
    ],
    [
      'training_mark_reviews',
      [
        'feedback_id uuid',
        'item_id uuid',
        'set_number integer',
        'action training_mark_review_action',
        'original_value numeric',
        'corrected_text character varying?',
        'corrected_value numeric?',
        'reason text',
        'reviewed_by uuid',
        `reviewed_at ${TIMESTAMP} = now()`,
      ],
    ],
    ['athlete_record_highlights', ['athlete_id uuid', 'discipline_id uuid', 'position integer']],
  ])('creates %s with the agreed columns', async (table, expected) => {
    expect(await columns(table)).toEqual(expected);
  });

  it('adds a nullable discipline to the training items', async () => {
    expect(await columns('training_items', ['discipline_id'])).toEqual(['discipline_id uuid?']);
  });

  it.each([
    ['competition_results', '(discipline_id)'],
    ['personal_marks', '(athlete_id, discipline_id)'],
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
              S3_TABLES.map((table) => sql`${table}`),
              sql`, `,
            )})
              or (c.conrelid = 'training_items'::regclass and a.attname = 'discipline_id'))`,
    );

    expect(rows.map((row) => row.fk).sort()).toEqual([
      'athlete_record_highlights.athlete_id -> athletes',
      'athlete_record_highlights.discipline_id -> disciplines',
      'competition_results.category_id -> categories',
      'competition_results.created_by -> users',
      'competition_results.discipline_id -> disciplines',
      'competition_results.participation_id -> event_participations',
      'competition_results.updated_by -> users',
      'personal_marks.athlete_id -> athletes',
      'personal_marks.created_by -> users',
      'personal_marks.discipline_id -> disciplines',
      'personal_marks.updated_by -> users',
      'training_items.discipline_id -> disciplines',
      'training_mark_reviews.feedback_id -> training_feedbacks',
      'training_mark_reviews.item_id -> training_items',
      'training_mark_reviews.reviewed_by -> users',
    ]);
  });

  it('keeps a review when the family replaces the repetition (M7-D22)', async () => {
    await run(sql`delete from training_item_results where feedback_id = ${answer.feedback}`);

    const rows = await run(sql`select count(*)::int as n from training_mark_reviews`);
    expect(Number(rows[0]!.n)).toBeGreaterThan(0);
  });

  it('refuses to delete a participation with results', async () => {
    const statement = run(sql`delete from event_participations where id = ${participationId}`);

    expect((await violation(statement)).code).toBe('23503');
  });

  it('refuses an unknown discipline on a training item', async () => {
    expect((await violation(item(6, true, UNKNOWN))).code).toBe('23503');
  });
});

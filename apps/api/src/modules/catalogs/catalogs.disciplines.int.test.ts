import type { StoredRole } from '@escolinha/shared';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { auditLogs, categories, disciplines, modalities } from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';
import { seedCatalogDefaults } from './catalogs.seed.js';

const PATH = '/api/catalogs/disciplines';
const PROGRAMME = `${PATH}/programme`;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db });
  await seedCatalogDefaults(connection.db);
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

interface Caller {
  userId: string;
  cookie: string;
}

interface Discipline {
  id: string;
  code: string | null;
  name: string;
  [field: string]: unknown;
}

interface ErrorBody {
  error: { code: string; message: string };
}

let counter = 0;
async function caller(roles: StoredRole[]): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `provas-${counter++}@example.org`,
    password: 'Senha-Senha-1',
    roles,
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, cookie: session.token };
}

function call(method: 'GET' | 'POST' | 'PATCH', url: string, who: Caller | null, payload?: object) {
  return app.inject({
    method,
    url,
    headers: {
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
      ...(who ? { cookie: `jp_session=${who.cookie}` } : {}),
    },
    ...(payload === undefined ? {} : { payload }),
  });
}

async function modalityId(code = 'sprints'): Promise<string> {
  const [row] = await db().select().from(modalities).where(eq(modalities.code, code));
  return row!.id;
}

async function categoryId(code: string): Promise<string> {
  const [row] = await db().select().from(categories).where(eq(categories.code, code));
  return row!.id;
}

async function stored(id: string) {
  const [row] = await db().select().from(disciplines).where(eq(disciplines.id, id));
  return row!;
}

const auditOf = (entityId: string) =>
  db().select().from(auditLogs).where(eq(auditLogs.entityId, entityId));

/** A 100 m of its own, with no code, so a test never touches the seeded rows. */
async function aDiscipline() {
  const [row] = await db()
    .insert(disciplines)
    .values({
      modalityId: await modalityId(),
      name: `Prova ${counter++}`,
      measurement: 'time',
      better: 'lower',
      distanceM: 100,
    })
    .returning();
  return row!;
}

describe('GET /catalogs/disciplines: the catalogue fields', () => {
  it('returns code, kind, distance, wind and official', async () => {
    const response = await call('GET', PATH, await caller(['coach']));

    expect(response.statusCode).toBe(200);
    const found = response.json<Discipline[]>();
    expect(found.find((row) => row.code === 'run_100')).toMatchObject({
      name: '100 m',
      kind: 'individual',
      distanceM: 100,
      windMeasured: true,
      official: true,
    });
    expect(found.find((row) => row.code === 'relay_4x75')).toMatchObject({
      kind: 'relay',
      distanceM: null,
      windMeasured: false,
    });
  });
});

describe('creating and editing the catalogue fields', () => {
  const body = async (extra: object = {}) => ({
    modalityId: await modalityId(),
    name: `Nova ${counter++}`,
    measurement: 'time',
    better: 'lower',
    ...extra,
  });

  it('stores kind, distance and wind, never a code or the official flag', async () => {
    const who = await caller(['management']);

    const response = await call(
      'POST',
      PATH,
      who,
      await body({
        kind: 'individual',
        distanceM: 400,
        windMeasured: true,
        official: true,
        code: 'run_x',
      }),
    );

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      kind: 'individual',
      distanceM: 400,
      windMeasured: true,
      official: false,
      code: null,
    });
  });

  it('edits kind, distance and wind of an unused discipline', async () => {
    const discipline = await aDiscipline();

    const response = await call('PATCH', `${PATH}/${discipline.id}`, await caller(['management']), {
      kind: 'relay',
      distanceM: null,
      windMeasured: true,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      kind: 'relay',
      distanceM: null,
      windMeasured: true,
    });
  });

  it.each([
    ['combined without points', { kind: 'combined' }],
    ['points that are not combined', { measurement: 'points', kind: 'individual' }],
  ])('refuses %s with 400 invalid_kind', async (_label, extra) => {
    const who = await caller(['management']);
    const discipline = await aDiscipline();

    const created = await call('POST', PATH, who, await body(extra));
    const edited = await call('PATCH', `${PATH}/${discipline.id}`, who, extra);

    for (const response of [created, edited]) {
      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().error.code).toBe('invalid_kind');
    }
    expect(await stored(discipline.id)).toEqual(discipline);
  });

  it.each([{ distanceM: 0 }, { distanceM: 1.5 }, { kind: 'solo' }, { windMeasured: 'sim' }])(
    'refuses %o as invalid input',
    async (extra) => {
      const response = await call('POST', PATH, await caller(['management']), await body(extra));

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().error.code).toBe('validation_failed');
    },
  );
});

describe('the distance is only for an individual time discipline (M7-D15)', () => {
  const body = async (extra: object = {}) => ({
    modalityId: await modalityId(),
    name: `Nova ${counter++}`,
    measurement: 'time',
    better: 'lower',
    ...extra,
  });

  it.each([
    ['a jump', { measurement: 'distance', better: 'higher', distanceM: 100 }],
    ['a relay', { kind: 'relay', distanceM: 400 }],
    ['a combined event', { measurement: 'points', better: 'higher', distanceM: 100 }],
  ])('refuses a distance on %s at creation (400 distance_not_allowed)', async (_label, extra) => {
    const response = await call('POST', PATH, await caller(['management']), await body(extra));

    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().error.code).toBe('distance_not_allowed');
  });

  it.each([
    ['a distance on a jump', { measurement: 'distance', better: 'higher' }, { distanceM: 100 }],
    ['a distance on a relay', { kind: 'relay' }, { distanceM: 400 }],
    ['a new measurement that keeps the distance', {}, { measurement: 'distance' }],
    ['a new kind that keeps the distance', {}, { kind: 'relay' }],
  ] as const)('refuses an edit giving %s, database unchanged', async (_label, start, patch) => {
    const who = await caller(['management']);
    const discipline = await aDiscipline();
    await db()
      .update(disciplines)
      .set({ distanceM: Object.keys(start).length > 0 ? null : 100, ...start })
      .where(eq(disciplines.id, discipline.id));
    const before = await stored(discipline.id);

    const response = await call('PATCH', `${PATH}/${discipline.id}`, who, patch);

    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().error.code).toBe('distance_not_allowed');
    expect(await stored(discipline.id)).toEqual(before);
    expect(await auditOf(discipline.id)).toHaveLength(0);
  });

  it('takes a distance on an individual time discipline, and a change that drops it', async () => {
    const who = await caller(['management']);
    const created = await call('POST', PATH, who, await body({ distanceM: 150 }));
    expect(created.statusCode).toBe(201);
    const discipline = await aDiscipline();

    const edited = await call('PATCH', `${PATH}/${discipline.id}`, who, {
      measurement: 'distance',
      better: 'higher',
      distanceM: null,
    });

    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ measurement: 'distance', distanceM: null });
  });

  it('still renames a row that kept a distance from before the rule', async () => {
    const discipline = await aDiscipline();
    await db().update(disciplines).set({ kind: 'relay' }).where(eq(disciplines.id, discipline.id));

    const response = await call('PATCH', `${PATH}/${discipline.id}`, await caller(['management']), {
      name: 'Revezamento antigo',
    });

    expect(response.statusCode).toBe(200);
  });
});

describe('GET /catalogs/disciplines/programme', () => {
  const url = (category: string, sex: string) => `${PROGRAMME}?categoryId=${category}&sex=${sex}`;
  const codesOf = async (category: string, sex: string, who: Caller) => {
    const response = await call('GET', url(await categoryId(category), sex), who);
    expect(response.statusCode).toBe(200);
    return response.json<Discipline[]>().map((row) => row.code);
  };

  it('answers the programme of the category and sex, to any session', async () => {
    const who = await caller([]);

    const female = await codesOf('u16', 'female', who);
    const male = await codesOf('u16', 'male', who);

    expect(female).toHaveLength(18);
    expect(female).toEqual(expect.arrayContaining(['hurdles_80_762', 'pentathlon_f']));
    expect(female).not.toContain('hexathlon_m');
    expect(male).toContain('hexathlon_m');
    expect(await codesOf('initiation', 'female', who)).toEqual([]);
  });

  it('carries the discipline fields and is never cached', async () => {
    const response = await call(
      'GET',
      url(await categoryId('u14'), 'male'),
      await caller(['coach']),
    );

    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json<Discipline[]>().find((row) => row.code === 'run_60')).toMatchObject({
      name: '60 m',
      measurement: 'time',
      better: 'lower',
      kind: 'individual',
      distanceM: 60,
      official: true,
      active: true,
    });
  });

  it('leaves out a deactivated discipline', async () => {
    const who = await caller(['management']);
    const setActive = (active: boolean) =>
      db().update(disciplines).set({ active }).where(eq(disciplines.code, 'run_75'));
    await setActive(false);

    expect(await codesOf('u16', 'female', who)).not.toContain('run_75');

    await setActive(true);
  });

  it('answers an empty list for an unknown category', async () => {
    const response = await call('GET', url(MISSING_ID, 'male'), await caller(['management']));

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([]);
  });

  it.each([
    `${PROGRAMME}`,
    `${PROGRAMME}?sex=male`,
    `${PROGRAMME}?categoryId=${MISSING_ID}`,
    `${PROGRAMME}?categoryId=u16&sex=male`,
    `${PROGRAMME}?categoryId=${MISSING_ID}&sex=other`,
  ])('refuses %s with 400', async (query) => {
    const response = await call('GET', query, await caller(['management']));

    expect(response.statusCode).toBe(400);
  });

  it('answers 401 without a session', async () => {
    const response = await call('GET', url(await categoryId('u16'), 'female'), null);

    expect(response.statusCode).toBe(401);
    expect(response.json<ErrorBody>().error.code).toBe('unauthorized');
  });
});

describe('409 discipline_in_use', () => {
  type Query = ReturnType<typeof sql>;
  type Executor = Pick<DbConnection['db'], 'execute'>;
  const insertId = async (executor: Executor, query: Query): Promise<string> =>
    String((await executor.execute(query))[0]!.id);

  async function anAthlete() {
    const person = await insertId(
      db(),
      sql`insert into people (full_name) values (${`Atleta ${counter++}`}) returning id`,
    );
    return insertId(
      db(),
      sql`insert into athletes (person_id, registration_number, enrolled_at)
          values (${person}, nextval('athlete_registration_seq'), '2026-01-01') returning id`,
    );
  }

  const insertPersonalMark = (
    executor: Executor,
    disciplineId: string,
    athleteId: string,
    userId: string,
  ) =>
    executor.execute(
      sql`insert into personal_marks (athlete_id, discipline_id, date, context, mark_text,
                                      mark_value, entered_as, created_by)
          values (${athleteId}, ${disciplineId}, '2026-12-01', 'training', '13"10', 13100,
                  'staff', ${userId})`,
    );

  const USES: [string, (disciplineId: string, userId: string) => Promise<unknown>][] = [
    [
      'a competition result',
      async (disciplineId, userId) => {
        const event = await insertId(
          db(),
          sql`insert into events (title, type, starts_at, ends_at, created_by)
              values ('Estadual', 'external_competition', '2026-12-12T11:00:00Z',
                      '2026-12-12T13:00:00Z', ${userId}) returning id`,
        );
        const participation = await insertId(
          db(),
          sql`insert into event_participations (event_id, athlete_id, origin, added_by)
              values (${event}, ${await anAthlete()}, 'convoked', ${userId}) returning id`,
        );
        await db().execute(
          sql`insert into competition_results (participation_id, discipline_id, phase, position,
                                               entered_as, created_by)
              values (${participation}, ${disciplineId}, 'final', 1, 'staff', ${userId})`,
        );
      },
    ],
    [
      'a personal mark',
      async (disciplineId, userId) =>
        insertPersonalMark(db(), disciplineId, await anAthlete(), userId),
    ],
    [
      'a training item link',
      async (disciplineId, userId) => {
        const coach = await insertId(
          db(),
          sql`insert into coaches (user_id) values (${userId}) returning id`,
        );
        const training = await insertId(
          db(),
          sql`insert into trainings (coach_id, title, mode)
              values (${coach}, 'Tiros', 'prescribed') returning id`,
        );
        const block = await insertId(
          db(),
          sql`insert into training_blocks (training_id, kind, position)
              values (${training}, 'main', 1) returning id`,
        );
        await db().execute(
          sql`insert into training_items (block_id, position, exercise, records_result,
                                          result_measurement, discipline_id)
              values (${block}, 1, '100 m', true, 'time', ${disciplineId})`,
        );
      },
    ],
  ];

  const CHANGES = [
    // A distance stays only on a flat run, so these two also drop it.
    ['measurement', { measurement: 'distance', distanceM: null }],
    ['direction', { better: 'higher' }],
    ['kind', { kind: 'relay', distanceM: null }],
    ['distance', { distanceM: 200 }],
    ['distance to none', { distanceM: null }],
  ] as const;

  describe.each(USES)('with %s', (_label, use) => {
    let who: Caller;
    let discipline: Awaited<ReturnType<typeof aDiscipline>>;

    beforeAll(async () => {
      who = await caller(['management']);
      discipline = await aDiscipline();
      await use(discipline.id, who.userId);
    });

    it.each(CHANGES)('refuses to change the %s', async (_field, patch) => {
      const response = await call('PATCH', `${PATH}/${discipline.id}`, who, patch);

      expect(response.statusCode).toBe(409);
      expect(response.json<ErrorBody>().error).toEqual({
        code: 'discipline_in_use',
        message: expect.stringContaining('já tem marcas') as unknown,
      });
      expect(await stored(discipline.id)).toEqual(discipline);
      expect(await auditOf(discipline.id)).toHaveLength(0);
    });

    it('still renames, moves, sets the wind field and deactivates it', async () => {
      const edited = await call('PATCH', `${PATH}/${discipline.id}`, who, {
        name: 'Renomeada',
        modalityId: await modalityId('road'),
        windMeasured: true,
        // The values it already has are not a change.
        measurement: 'time',
        better: 'lower',
        kind: 'individual',
        distanceM: 100,
      });
      const deactivated = await call('POST', `${PATH}/${discipline.id}/deactivate`, who);

      expect(edited.statusCode).toBe(200);
      expect(deactivated.statusCode).toBe(200);
      expect(deactivated.json()).toMatchObject({ name: 'Renomeada', active: false });
    });
  });

  it('waits for a mark that is being saved and then refuses the change', async () => {
    const who = await caller(['management']);
    const discipline = await aDiscipline();
    const athlete = await anAthlete();
    const writer = createDb(database.url);
    let commit = () => {};
    const held = new Promise<void>((resolve) => (commit = resolve));
    let inserted = () => {};
    const started = new Promise<void>((resolve) => (inserted = resolve));
    const writing = writer.db.transaction(async (tx) => {
      await insertPersonalMark(tx, discipline.id, athlete, who.userId);
      inserted();
      await held;
    });
    try {
      await started;
      let settled = false;
      const patching = call('PATCH', `${PATH}/${discipline.id}`, who, { better: 'higher' }).then(
        (response) => {
          settled = true;
          return response;
        },
      );
      await vi.waitFor(async () => {
        const [row] = await db().execute(
          sql`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock'`,
        );
        expect(settled || Number(row!.n) > 0).toBe(true);
      });
      commit();
      await writing;

      const response = await patching;
      expect(response.statusCode).toBe(409);
      expect((await stored(discipline.id)).better).toBe('lower');
    } finally {
      commit();
      await writer.close();
    }
  });
});

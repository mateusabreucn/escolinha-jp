import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StoredRole } from '@escolinha/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixtures, multipartForm } from '../../../test/helpers/files.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  auditLogs,
  coaches,
  disciplines,
  files,
  groupMembers,
  groups,
  modalities,
  people,
  trainingAssignmentExclusions,
  trainingAssignments,
  trainingBlocks,
  trainingFeedbacks,
  trainingItems,
  trainings,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const MB = 1024 * 1024;
const NOW = new Date('2026-12-01T15:00:00Z');

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
const db = () => connection.db;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-trainings-'));
  const config = testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir });
  app = await buildApp({ config, db: connection.db, now: () => NOW });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

// Callers and fixtures

interface Caller {
  userId: string;
  personId: string;
  cookie: string;
  /** `coaches.id`, for coach callers. */
  coachId: string | null;
  fullName: string;
}

let counter = 0;

async function caller(roles: StoredRole[] = [], fullName?: string): Promise<Caller> {
  const name = fullName ?? `Pessoa ${counter}`;
  const user = await createTestUser(db(), {
    email: `treinos-${counter++}@example.org`,
    password: PASSWORD,
    fullName: name,
    roles,
    status: 'active',
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  const [coach] = await db()
    .select({ id: coaches.id })
    .from(coaches)
    .where(eq(coaches.userId, user.id));
  return {
    userId: user.id,
    personId: user.personId,
    cookie: session.token,
    coachId: coach?.id ?? null,
    fullName: name,
  };
}

let registration = 8000;

/** An athlete with their own login: the athlete derived role. */
async function athleteCaller(): Promise<Caller & { athleteId: string }> {
  const who = await caller([]);
  const [athlete] = await db()
    .insert(athletes)
    .values({
      personId: who.personId,
      registrationNumber: registration++,
      enrolledAt: '2026-02-01',
    })
    .returning({ id: athletes.id });
  return { ...who, athleteId: athlete!.id };
}

async function createAthlete(): Promise<string> {
  const [person] = await db()
    .insert(people)
    .values({ fullName: `Atleta ${registration}` })
    .returning({ id: people.id });
  const [athlete] = await db()
    .insert(athletes)
    .values({ personId: person!.id, registrationNumber: registration++, enrolledAt: '2026-02-01' })
    .returning({ id: athletes.id });
  return athlete!.id;
}

async function createGroup(): Promise<string> {
  const [row] = await db()
    .insert(groups)
    .values({ name: `Grupo ${counter++}` })
    .returning({ id: groups.id });
  return row!.id;
}

async function assign(trainingId: string): Promise<string> {
  const [row] = await db()
    .insert(trainingAssignments)
    .values({ trainingId, groupId: await createGroup(), date: '2026-12-03' })
    .returning({ id: trainingAssignments.id });
  return row!.id;
}

/** Assigns the training to a fresh group the athlete is a member of; answers the assignment. */
async function assignToMember(trainingId: string, athleteId: string): Promise<string> {
  const groupId = await createGroup();
  await db().insert(groupMembers).values({ groupId, athleteId, joinedAt: '2026-11-01' });
  const [row] = await db()
    .insert(trainingAssignments)
    .values({ trainingId, groupId, date: '2026-12-03' })
    .returning({ id: trainingAssignments.id });
  return row!.id;
}

/** A guardian with a login, linked to the athlete. */
async function guardianOf(athleteId: string): Promise<Caller> {
  const who = await caller([]);
  await db()
    .insert(athleteGuardians)
    .values({ athleteId, guardianPersonId: who.personId, relationship: 'father' });
  return who;
}

/** A feedback row inserted directly: the first answer locks the content (M5-D6). */
async function answer(assignmentId: string): Promise<void> {
  await db()
    .insert(trainingFeedbacks)
    .values({ assignmentId, athleteId: await createAthlete(), completed: true });
}

/** The parts of a `Training` body the tests read. */
interface TrainingJson {
  id: string;
  blocks: {
    kind: string;
    position: number;
    items: { position: number; exercise: string }[];
  }[];
}

const CONTENT = {
  mode: 'prescribed',
  blocks: [
    {
      kind: 'warmup',
      position: 1,
      items: [
        { position: 1, exercise: 'Trote' },
        { position: 2, exercise: 'Educativos de corrida', sets: 3, reps: '20 m' },
      ],
    },
    {
      kind: 'main',
      position: 2,
      items: [
        {
          position: 1,
          exercise: 'Tiros de 100 m',
          sets: 6,
          target: '14"',
          rest: '2 min',
          recordsResult: true,
          resultMeasurement: 'time',
        },
      ],
    },
  ],
} as const;

async function createTraining(
  owner: Caller,
  body: Record<string, unknown> = {},
): Promise<TrainingJson> {
  const response = await call('POST', '/api/trainings', owner, {
    title: `Treino ${counter++}`,
    goal: 'Velocidade',
    notes: 'Levar cones',
    ...CONTENT,
    ...body,
  });
  expect(response.statusCode).toBe(201);
  return response.json<TrainingJson>();
}

function call(method: string, url: string, who: Caller | null, payload?: unknown) {
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers.origin = TEST_APP_URL;
  return app.inject({
    method: method as 'GET',
    url,
    headers,
    ...(who ? { cookies: { [COOKIE]: who.cookie } } : {}),
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

function uploadPdf(
  trainingId: string,
  who: Caller | null,
  content: Buffer,
  filename = 'treino.pdf',
) {
  const { payload, headers } = multipartForm([
    { name: 'file', filename, content, contentType: 'application/pdf' },
  ]);
  return app.inject({
    method: 'PUT',
    url: `/api/trainings/${trainingId}/pdf`,
    headers: { ...headers, origin: TEST_APP_URL },
    payload,
    ...(who ? { cookies: { [COOKIE]: who.cookie } } : {}),
  });
}

/** Everything a write could change about one training, to prove a refusal changed nothing. */
async function snapshot(trainingId: string) {
  const [training] = await db().select().from(trainings).where(eq(trainings.id, trainingId));
  const blocks = await db()
    .select()
    .from(trainingBlocks)
    .where(eq(trainingBlocks.trainingId, trainingId))
    .orderBy(asc(trainingBlocks.position));
  const items =
    blocks.length === 0
      ? []
      : await db()
          .select()
          .from(trainingItems)
          .where(
            inArray(
              trainingItems.blockId,
              blocks.map((block) => block.id),
            ),
          )
          .orderBy(asc(trainingItems.blockId), asc(trainingItems.position));
  return { training, blocks, items };
}

async function auditOf(entityId: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'training'), eq(auditLogs.entityId, entityId)))
    .orderBy(asc(auditLogs.id));
}

const errorCode = (response: { json: <T>() => T }) =>
  response.json<{ error: { code: string } }>().error.code;

// Tests

describe('authentication', () => {
  it.each([
    ['GET', '/api/trainings'],
    ['POST', '/api/trainings'],
    ['GET', `/api/trainings/${MISSING_ID}`],
    ['PATCH', `/api/trainings/${MISSING_ID}`],
    ['PUT', `/api/trainings/${MISSING_ID}/content`],
    ['GET', `/api/trainings/${MISSING_ID}/pdf`],
    ['POST', `/api/trainings/${MISSING_ID}/duplicate`],
    ['DELETE', `/api/trainings/${MISSING_ID}`],
  ])('%s %s answers 401 without a session', async (method, url) => {
    const response = await call(method, url, null, method === 'GET' ? undefined : {});
    expect(response.statusCode).toBe(401);
  });

  it('PUT /trainings/:id/pdf answers 401 without a session', async () => {
    const response = await uploadPdf(MISSING_ID, null, fixtures.pdf());
    expect(response.statusCode).toBe(401);
  });
});

describe('POST /trainings', () => {
  it('creates a training owned by the coach, with its blocks and items in order', async () => {
    const coach = await caller(['coach'], 'Carla Treinadora');
    const response = await call('POST', '/api/trainings', coach, {
      title: 'Velocidade de base',
      goal: 'Aceleração',
      notes: 'Pista 1',
      ...CONTENT,
    });

    expect(response.statusCode).toBe(201);
    const body = response.json<TrainingJson>();
    expect(body).toMatchObject({
      title: 'Velocidade de base',
      goal: 'Aceleração',
      notes: 'Pista 1',
      mode: 'prescribed',
      owner: { userId: coach.userId, name: 'Carla Treinadora' },
      sourceTrainingId: null,
      inUse: false,
      locked: false,
      pdf: null,
    });
    expect(body.blocks).toHaveLength(2);
    expect(body.blocks[0]).toMatchObject({ kind: 'warmup', position: 1 });
    expect(body.blocks[0]?.items.map((item) => item.exercise)).toEqual([
      'Trote',
      'Educativos de corrida',
    ]);
    expect(body.blocks[1]?.items[0]).toMatchObject({
      exercise: 'Tiros de 100 m',
      sets: 6,
      recordsResult: true,
      resultMeasurement: 'time',
    });

    const [row] = await db().select().from(trainings).where(eq(trainings.id, body.id));
    expect(row?.coachId).toBe(coach.coachId);
    const audit = await auditOf(body.id);
    expect(audit.map((entry) => entry.action)).toEqual(['training.create']);
    expect(audit[0]?.actorUserId).toBe(coach.userId);
  });

  it('creates a PDF training with no content', async () => {
    const coach = await caller(['coach']);
    const response = await call('POST', '/api/trainings', coach, {
      title: 'Planilha',
      mode: 'pdf',
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ mode: 'pdf', blocks: [], goal: null, notes: null });
  });

  it('lets management who also coach create one', async () => {
    const both = await caller(['management', 'coach']);
    const response = await call('POST', '/api/trainings', both, { title: 'Gestão', mode: 'pdf' });
    expect(response.statusCode).toBe(201);
  });

  it.each([
    ['admin', ['admin']],
    ['management', ['management']],
    ['a user with no role', []],
  ] as [string, StoredRole[]][])(
    'refuses %s without the coach role with 403 and creates nothing',
    async (_name, roles) => {
      const who = await caller(roles);
      const title = `Sem treinador ${counter++}`;
      const response = await call('POST', '/api/trainings', who, { title, mode: 'pdf' });
      expect(response.statusCode).toBe(403);
      expect(await db().select().from(trainings).where(eq(trainings.title, title))).toEqual([]);
    },
  );

  it.each([
    ['no title', { mode: 'pdf' }],
    ['an unknown mode', { title: 'x', mode: 'video' }],
    [
      'a result item without a measurement',
      {
        title: 'x',
        mode: 'prescribed',
        blocks: [
          {
            kind: 'main',
            position: 1,
            items: [{ position: 1, exercise: 'x', recordsResult: true }],
          },
        ],
      },
    ],
    [
      'a measurement on an item that records nothing',
      {
        title: 'x',
        mode: 'prescribed',
        blocks: [
          {
            kind: 'main',
            position: 1,
            items: [{ position: 1, exercise: 'x', resultMeasurement: 'time' }],
          },
        ],
      },
    ],
    [
      'two blocks at the same position',
      {
        title: 'x',
        mode: 'prescribed',
        blocks: [
          { kind: 'main', position: 1 },
          { kind: 'cooldown', position: 1 },
        ],
      },
    ],
  ])('answers 400 for %s', async (_name, body) => {
    const coach = await caller(['coach']);
    const response = await call('POST', '/api/trainings', coach, body);
    expect(response.statusCode).toBe(400);
  });
});

describe('GET /trainings', () => {
  it('lists the whole library to any coach, with owner name, mode and inUse', async () => {
    const owner = await caller(['coach'], 'Dono da Biblioteca');
    const reader = await caller(['coach']);
    const used = await createTraining(owner, { title: 'Biblioteca usado' });
    await assign(used.id);
    const unused = await createTraining(owner, {
      title: 'Biblioteca livre',
      mode: 'pdf',
      blocks: [],
    });

    const response = await call('GET', '/api/trainings?search=Biblioteca', reader);
    expect(response.statusCode).toBe(200);
    const rows = response.json<{ id: string }[]>();
    expect(rows.find((row) => row.id === used.id)).toMatchObject({
      title: 'Biblioteca usado',
      mode: 'prescribed',
      owner: { userId: owner.userId, name: 'Dono da Biblioteca' },
      inUse: true,
      hasPdf: false,
    });
    expect(rows.find((row) => row.id === unused.id)).toMatchObject({ mode: 'pdf', inUse: false });
  });

  it('filters by title', async () => {
    const coach = await caller(['coach']);
    const match = await createTraining(coach, { title: 'Saltos ornamentais xyz' });
    await createTraining(coach, { title: 'Outro qualquer' });
    const response = await call('GET', '/api/trainings?search=ornamentais%20xyz', coach);
    expect(response.json<{ id: string }[]>().map((row) => row.id)).toEqual([match.id]);
  });

  it('?mine=true lists only the caller’s trainings; staff who do not coach get none', async () => {
    const mineCoach = await caller(['coach']);
    const other = await caller(['coach']);
    const mine = await createTraining(mineCoach);
    await createTraining(other);

    const response = await call('GET', '/api/trainings?mine=true', mineCoach);
    expect(response.json<{ id: string }[]>().map((row) => row.id)).toEqual([mine.id]);

    const management = await caller(['management']);
    const none = await call('GET', '/api/trainings?mine=true', management);
    expect(none.json()).toEqual([]);
  });

  it('lets management read the library', async () => {
    const response = await call('GET', '/api/trainings', await caller(['management']));
    expect(response.statusCode).toBe(200);
  });

  it('refuses an athlete with 403', async () => {
    const response = await call('GET', '/api/trainings', await athleteCaller());
    expect(response.statusCode).toBe(403);
  });

  it('answers 400 for an unknown mine value', async () => {
    const response = await call('GET', '/api/trainings?mine=maybe', await caller(['coach']));
    expect(response.statusCode).toBe(400);
  });
});

describe('GET /trainings/:id', () => {
  it('returns blocks and items ordered by position, whatever order they were sent in', async () => {
    const coach = await caller(['coach']);
    const created = await createTraining(coach, {
      blocks: [
        {
          kind: 'cooldown',
          position: 5,
          items: [
            { position: 9, exercise: 'Alongar' },
            { position: 3, exercise: 'Soltar' },
          ],
        },
        { kind: 'warmup', position: 2, items: [{ position: 1, exercise: 'Trote' }] },
      ],
    });

    const response = await call('GET', `/api/trainings/${created.id}`, await caller(['coach']));
    expect(response.statusCode).toBe(200);
    const blocks = response.json<TrainingJson>().blocks;
    expect(blocks.map((block) => [block.kind, block.position])).toEqual([
      ['warmup', 2],
      ['cooldown', 5],
    ]);
    expect(blocks[1]?.items.map((item) => [item.position, item.exercise])).toEqual([
      [3, 'Soltar'],
      [9, 'Alongar'],
    ]);
  });

  it('answers 404 for an unknown training', async () => {
    const response = await call('GET', `/api/trainings/${MISSING_ID}`, await caller(['coach']));
    expect(response.statusCode).toBe(404);
  });

  it('answers 400 for an id that is not a UUID', async () => {
    const response = await call('GET', '/api/trainings/abc', await caller(['coach']));
    expect(response.statusCode).toBe(400);
  });

  it('answers 404 to an athlete no assignment of the training reaches', async () => {
    const coach = await caller(['coach']);
    const training = await createTraining(coach);
    // Assigned, but to a group the athlete is not in.
    await assign(training.id);
    const response = await call('GET', `/api/trainings/${training.id}`, await athleteCaller());
    expect(response.statusCode).toBe(404);
  });

  it('lets an athlete and a guardian read a training an assignment reaches them with (M5-D9)', async () => {
    const coach = await caller(['coach']);
    const training = await createTraining(coach);
    const athlete = await athleteCaller();
    await assignToMember(training.id, athlete.athleteId);
    for (const who of [athlete, await guardianOf(athlete.athleteId)]) {
      const response = await call('GET', `/api/trainings/${training.id}`, who);
      expect(response.statusCode).toBe(200);
      expect(response.json<TrainingJson>().id).toBe(training.id);
    }
    const individual = await athleteCaller();
    await db()
      .insert(trainingAssignments)
      .values({ trainingId: training.id, athleteId: individual.athleteId, date: '2026-12-03' });
    expect((await call('GET', `/api/trainings/${training.id}`, individual)).statusCode).toBe(200);
  });

  it('answers 404 to an athlete excluded from the only assignment that would reach them', async () => {
    const coach = await caller(['coach']);
    const training = await createTraining(coach);
    const athlete = await athleteCaller();
    const assignmentId = await assignToMember(training.id, athlete.athleteId);
    await db()
      .insert(trainingAssignmentExclusions)
      .values({ assignmentId, athleteId: athlete.athleteId });
    const response = await call('GET', `/api/trainings/${training.id}`, athlete);
    expect(response.statusCode).toBe(404);
  });
});

describe('PATCH /trainings/:id', () => {
  it('lets the owner change title, goal and notes, and audits it', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner, { title: 'Antes' });
    const response = await call('PATCH', `/api/trainings/${training.id}`, owner, {
      title: 'Depois',
      goal: null,
      notes: 'Nova nota',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ title: 'Depois', goal: null, notes: 'Nova nota' });
    const audit = await auditOf(training.id);
    expect(audit.at(-1)).toMatchObject({
      action: 'training.update',
      changes: {
        title: { before: 'Antes', after: 'Depois' },
        goal: { before: 'Velocidade', after: null },
        notes: { before: 'Levar cones', after: 'Nova nota' },
      },
    });
  });

  it.each([['management'], ['admin']] as [StoredRole][])(
    'lets %s edit any training',
    async (role) => {
      const training = await createTraining(await caller(['coach']));
      const response = await call('PATCH', `/api/trainings/${training.id}`, await caller([role]), {
        title: `Por ${role}`,
      });
      expect(response.statusCode).toBe(200);
    },
  );

  it('refuses another coach with 403 and leaves the database unchanged', async () => {
    const training = await createTraining(await caller(['coach']));
    const before = await snapshot(training.id);
    const auditBefore = await auditOf(training.id);
    const response = await call('PATCH', `/api/trainings/${training.id}`, await caller(['coach']), {
      title: 'Invasão',
    });
    expect(response.statusCode).toBe(403);
    expect(await snapshot(training.id)).toEqual(before);
    expect(await auditOf(training.id)).toEqual(auditBefore);
  });

  it('keeps title, goal and notes editable after the first answer', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner);
    await answer(await assign(training.id));
    const response = await call('PATCH', `/api/trainings/${training.id}`, owner, { title: 'Ok' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ locked: true, inUse: true });
  });

  it('answers 404 for an unknown training and to an athlete', async () => {
    const missing = await call('PATCH', `/api/trainings/${MISSING_ID}`, await caller(['coach']), {
      title: 'x',
    });
    expect(missing.statusCode).toBe(404);
    const training = await createTraining(await caller(['coach']));
    const athlete = await call('PATCH', `/api/trainings/${training.id}`, await athleteCaller(), {
      title: 'x',
    });
    expect(athlete.statusCode).toBe(404);
  });

  it('answers 400 for an empty title', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner);
    const response = await call('PATCH', `/api/trainings/${training.id}`, owner, { title: ' ' });
    expect(response.statusCode).toBe(400);
  });
});

describe('PUT /trainings/:id/content', () => {
  it('replaces mode, blocks and items, keeping the positions sent', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner);
    const oldItemIds = (await snapshot(training.id)).items.map((item) => item.id);

    // The same positions with different rows: a delete-then-insert must not clash on the unique
    // positions, and the old rows must be gone.
    const response = await call('PUT', `/api/trainings/${training.id}/content`, owner, {
      mode: 'prescribed',
      blocks: [
        { kind: 'main', position: 1, items: [{ position: 2, exercise: 'Saltos' }] },
        {
          kind: 'cooldown',
          position: 2,
          items: [
            { position: 1, exercise: 'Trote leve' },
            { position: 4, exercise: 'Alongamento' },
          ],
        },
        { kind: 'drills', position: 7, items: [] },
      ],
    });

    expect(response.statusCode).toBe(200);
    const blocks = response.json<TrainingJson>().blocks;
    expect(
      blocks.map((block) => ({
        kind: block.kind,
        position: block.position,
        items: block.items.map((item) => [item.position, item.exercise]),
      })),
    ).toEqual([
      { kind: 'main', position: 1, items: [[2, 'Saltos']] },
      {
        kind: 'cooldown',
        position: 2,
        items: [
          [1, 'Trote leve'],
          [4, 'Alongamento'],
        ],
      },
      { kind: 'drills', position: 7, items: [] },
    ]);
    const after = await snapshot(training.id);
    expect(after.items.map((item) => item.id).filter((id) => oldItemIds.includes(id))).toEqual([]);
    expect(after.blocks).toHaveLength(3);
    expect((await auditOf(training.id)).at(-1)?.action).toBe('training.update');
  });

  it('switches to PDF mode with no blocks', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner);
    const response = await call('PUT', `/api/trainings/${training.id}/content`, owner, {
      mode: 'pdf',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ mode: 'pdf', blocks: [] });
    expect((await snapshot(training.id)).items).toEqual([]);
  });

  it('is still free while the training is assigned but nobody answered', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner);
    await assign(training.id);
    const response = await call('PUT', `/api/trainings/${training.id}/content`, owner, {
      mode: 'pdf',
    });
    expect(response.statusCode).toBe(200);
  });

  it('answers 409 training_has_feedback after the first answer, changing nothing', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner);
    await answer(await assign(training.id));
    const before = await snapshot(training.id);

    const response = await call('PUT', `/api/trainings/${training.id}/content`, owner, {
      mode: 'pdf',
    });

    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('training_has_feedback');
    expect(await snapshot(training.id)).toEqual(before);
  });

  it('locks management out too once answered', async () => {
    const training = await createTraining(await caller(['coach']));
    await answer(await assign(training.id));
    const response = await call(
      'PUT',
      `/api/trainings/${training.id}/content`,
      await caller(['management']),
      { mode: 'pdf' },
    );
    expect(response.statusCode).toBe(409);
  });

  it('refuses another coach with 403 and leaves the database unchanged', async () => {
    const training = await createTraining(await caller(['coach']));
    const before = await snapshot(training.id);
    const response = await call(
      'PUT',
      `/api/trainings/${training.id}/content`,
      await caller(['coach']),
      { mode: 'pdf' },
    );
    expect(response.statusCode).toBe(403);
    expect(await snapshot(training.id)).toEqual(before);
  });

  it('answers 400 for invalid content and 404 for an unknown training', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner);
    const invalid = await call('PUT', `/api/trainings/${training.id}/content`, owner, {
      mode: 'prescribed',
      blocks: [{ kind: 'main', position: 0 }],
    });
    expect(invalid.statusCode).toBe(400);
    const missing = await call('PUT', `/api/trainings/${MISSING_ID}/content`, owner, {
      mode: 'pdf',
    });
    expect(missing.statusCode).toBe(404);
  });
});

describe('PUT and GET /trainings/:id/pdf', () => {
  it('stores a PDF for the owner and streams it to another coach with the file headers', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner, { mode: 'pdf', blocks: [] });
    const content = fixtures.pdf(100);

    const upload = await uploadPdf(training.id, owner, content, 'Planilha da semana.pdf');
    expect(upload.statusCode).toBe(200);
    expect(upload.json()).toMatchObject({
      pdf: { name: 'Planilha da semana.pdf', sizeBytes: content.length },
    });
    const [row] = await db().select().from(trainings).where(eq(trainings.id, training.id));
    const [file] = await db().select().from(files).where(eq(files.id, row!.pdfFileId!));
    expect(file).toMatchObject({ kind: 'training_pdf', mimeType: 'application/pdf' });
    expect((await auditOf(training.id)).at(-1)).toMatchObject({
      action: 'training.update',
      changes: { pdfFileId: { before: null, after: file!.id } },
    });

    const download = await call(
      'GET',
      `/api/trainings/${training.id}/pdf`,
      await caller(['coach']),
    );
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toBe('application/pdf');
    expect(download.headers['x-content-type-options']).toBe('nosniff');
    expect(download.headers['cache-control']).toBe('private, no-store');
    expect(download.headers['content-disposition']).toMatch(/^inline; filename="Planilha/);
    expect(download.headers['content-security-policy']).toContain("default-src 'none'");
    expect(download.rawPayload.equals(content)).toBe(true);
  });

  it('refuses an .exe renamed .pdf with 400 and stores nothing', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner, { mode: 'pdf', blocks: [] });
    const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(510, 0x90)]);
    const filesBefore = await db().select({ id: files.id }).from(files);

    const response = await uploadPdf(training.id, owner, exe, 'treino.pdf');

    expect(response.statusCode).toBe(400);
    expect(errorCode(response)).toBe('file_type_not_allowed');
    expect(await db().select({ id: files.id }).from(files)).toEqual(filesBefore);
    expect((await snapshot(training.id)).training?.pdfFileId).toBeNull();
  });

  it('refuses an image: PDF only', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner, { mode: 'pdf', blocks: [] });
    const response = await uploadPdf(training.id, owner, fixtures.png(), 'foto.pdf');
    expect(response.statusCode).toBe(400);
    expect(errorCode(response)).toBe('file_type_not_allowed');
  });

  it('refuses an 11 MB PDF with 413 and stores nothing', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner, { mode: 'pdf', blocks: [] });
    const filesBefore = await db().select({ id: files.id }).from(files);
    const response = await uploadPdf(training.id, owner, fixtures.pdf(11 * MB));
    expect(response.statusCode).toBe(413);
    expect(errorCode(response)).toBe('file_too_large');
    expect(await db().select({ id: files.id }).from(files)).toEqual(filesBefore);
  });

  it('refuses another coach with 403, storing nothing', async () => {
    const training = await createTraining(await caller(['coach']), { mode: 'pdf', blocks: [] });
    const filesBefore = await db().select({ id: files.id }).from(files);
    const response = await uploadPdf(training.id, await caller(['coach']), fixtures.pdf());
    expect(response.statusCode).toBe(403);
    expect(await db().select({ id: files.id }).from(files)).toEqual(filesBefore);
  });

  it('answers 409 training_has_feedback once answered (the PDF is content, M5-D6)', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner, { mode: 'pdf', blocks: [] });
    await answer(await assign(training.id));
    const response = await uploadPdf(training.id, owner, fixtures.pdf());
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('training_has_feedback');
    expect((await snapshot(training.id)).training?.pdfFileId).toBeNull();
  });

  it('answers 400 for a body without the file part', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner, { mode: 'pdf', blocks: [] });
    const { payload, headers } = multipartForm([{ name: 'other', value: 'x' }]);
    const response = await app.inject({
      method: 'PUT',
      url: `/api/trainings/${training.id}/pdf`,
      headers: { ...headers, origin: TEST_APP_URL },
      payload,
      cookies: { [COOKIE]: owner.cookie },
    });
    expect(response.statusCode).toBe(400);
  });

  it('answers 404 pdf_not_found when the training has no PDF', async () => {
    const coach = await caller(['coach']);
    const training = await createTraining(coach);
    const response = await call('GET', `/api/trainings/${training.id}/pdf`, coach);
    expect(response.statusCode).toBe(404);
    expect(errorCode(response)).toBe('pdf_not_found');
  });

  it('answers 404 to an athlete no assignment of the training reaches', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner, { mode: 'pdf', blocks: [] });
    expect((await uploadPdf(training.id, owner, fixtures.pdf())).statusCode).toBe(200);
    await assign(training.id);
    const response = await call('GET', `/api/trainings/${training.id}/pdf`, await athleteCaller());
    expect(response.statusCode).toBe(404);
    expect(response.headers['content-type']).not.toBe('application/pdf');
  });

  it('lets a reached guardian download the PDF and answers 404 to a non-reached one', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner, { mode: 'pdf', blocks: [] });
    expect((await uploadPdf(training.id, owner, fixtures.pdf())).statusCode).toBe(200);
    const child = await createAthlete();
    await assignToMember(training.id, child);

    const reached = await call('GET', `/api/trainings/${training.id}/pdf`, await guardianOf(child));
    expect(reached.statusCode).toBe(200);
    expect(reached.headers['content-type']).toBe('application/pdf');

    const other = await call(
      'GET',
      `/api/trainings/${training.id}/pdf`,
      await guardianOf(await createAthlete()),
    );
    expect(other.statusCode).toBe(404);
    expect(other.headers['content-type']).not.toBe('application/pdf');
  });
});

describe('POST /trainings/:id/duplicate', () => {
  it('copies content and the same PDF for another coach, who owns the copy', async () => {
    const owner = await caller(['coach']);
    const original = await createTraining(owner, { title: 'Original' });
    expect((await uploadPdf(original.id, owner, fixtures.pdf())).statusCode).toBe(200);
    await answer(await assign(original.id));
    const copier = await caller(['coach'], 'Quem Copiou');

    const response = await call('POST', `/api/trainings/${original.id}/duplicate`, copier);

    expect(response.statusCode).toBe(201);
    const copy = response.json<TrainingJson>();
    expect(copy).toMatchObject({
      title: 'Original (cópia)',
      goal: 'Velocidade',
      notes: 'Levar cones',
      mode: 'prescribed',
      owner: { userId: copier.userId, name: 'Quem Copiou' },
      sourceTrainingId: original.id,
      inUse: false,
      locked: false,
    });
    const source = await snapshot(original.id);
    const target = await snapshot(copy.id);
    expect(target.training?.pdfFileId).toBe(source.training?.pdfFileId);
    expect(target.training?.coachId).toBe(copier.coachId);
    const shape = (rows: typeof source) => ({
      blocks: rows.blocks.map(({ kind, position }) => ({ kind, position })),
      items: rows.items
        .map((item) => ({ ...item, id: undefined, blockId: undefined }))
        .sort((a, b) => a.exercise.localeCompare(b.exercise)),
    });
    expect(shape(target)).toEqual(shape(source));
    expect(target.blocks.map((block) => block.id)).not.toContain(source.blocks[0]?.id);
    expect(
      await db()
        .select()
        .from(trainingAssignments)
        .where(eq(trainingAssignments.trainingId, copy.id)),
    ).toEqual([]);
    expect((await auditOf(copy.id)).map((entry) => entry.action)).toEqual(['training.duplicate']);
  });

  it('keeps the discipline an item counts for (M7-D20)', async () => {
    const owner = await caller(['coach']);
    const original = await createTraining(owner);
    const [modality] = await db()
      .insert(modalities)
      .values({ name: 'Corrida' })
      .returning({ id: modalities.id });
    const [discipline] = await db()
      .insert(disciplines)
      .values({ modalityId: modality!.id, name: '100 m', measurement: 'time', better: 'lower' })
      .returning({ id: disciplines.id });
    // No route writes the link yet.
    await db()
      .update(trainingItems)
      .set({ disciplineId: discipline!.id })
      .where(
        inArray(
          trainingItems.id,
          (await snapshot(original.id)).items
            .filter((item) => item.recordsResult)
            .map((item) => item.id),
        ),
      );

    const response = await call('POST', `/api/trainings/${original.id}/duplicate`, owner);

    expect(response.statusCode).toBe(201);
    const { items } = await snapshot(response.json<TrainingJson>().id);
    expect(items.filter((item) => item.disciplineId !== null)).toMatchObject([
      { exercise: 'Tiros de 100 m', disciplineId: discipline!.id },
    ]);
  });

  it('refuses admin without the coach role with 403 and copies nothing', async () => {
    const original = await createTraining(await caller(['coach']));
    const count = (await db().select({ id: trainings.id }).from(trainings)).length;
    const response = await call(
      'POST',
      `/api/trainings/${original.id}/duplicate`,
      await caller(['admin']),
    );
    expect(response.statusCode).toBe(403);
    expect((await db().select({ id: trainings.id }).from(trainings)).length).toBe(count);
  });

  it('answers 404 for an unknown training', async () => {
    const response = await call(
      'POST',
      `/api/trainings/${MISSING_ID}/duplicate`,
      await caller(['coach']),
    );
    expect(response.statusCode).toBe(404);
  });
});

describe('DELETE /trainings/:id', () => {
  it('deletes a training with no assignments for the owner, and audits it', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner);
    const blockIds = (await snapshot(training.id)).blocks.map((block) => block.id);

    const response = await call('DELETE', `/api/trainings/${training.id}`, owner);

    expect(response.statusCode).toBe(204);
    expect(await db().select().from(trainings).where(eq(trainings.id, training.id))).toEqual([]);
    expect(
      await db().select().from(trainingItems).where(inArray(trainingItems.blockId, blockIds)),
    ).toEqual([]);
    expect((await auditOf(training.id)).at(-1)?.action).toBe('training.delete');
  });

  it('deletes an original that was duplicated: the copy keeps its content', async () => {
    const owner = await caller(['coach']);
    const original = await createTraining(owner);
    const copy = await call('POST', `/api/trainings/${original.id}/duplicate`, owner);
    const response = await call('DELETE', `/api/trainings/${original.id}`, owner);
    expect(response.statusCode).toBe(204);
    const kept = await call('GET', `/api/trainings/${copy.json<TrainingJson>().id}`, owner);
    expect(kept.json()).toMatchObject({ sourceTrainingId: null });
    expect(kept.json<TrainingJson>().blocks).toHaveLength(2);
  });

  // DEV-183: unlinking the copies is a change to them, so each one gets its own audit entry.
  it('audits the source link of every copy it unlinks, and only theirs', async () => {
    const owner = await caller(['coach']);
    const original = await createTraining(owner);
    const bystander = await createTraining(owner);
    const copies = [
      (await call('POST', `/api/trainings/${original.id}/duplicate`, owner)).json<TrainingJson>(),
      (await call('POST', `/api/trainings/${original.id}/duplicate`, owner)).json<TrainingJson>(),
    ];
    const unrelated = (
      await call('POST', `/api/trainings/${bystander.id}/duplicate`, owner)
    ).json<TrainingJson>();

    const response = await call('DELETE', `/api/trainings/${original.id}`, owner);

    expect(response.statusCode).toBe(204);
    for (const copy of copies) {
      const last = (await auditOf(copy.id)).at(-1);
      expect(last).toMatchObject({
        action: 'training.update',
        actorUserId: owner.userId,
        changes: { sourceTrainingId: { before: original.id, after: null } },
      });
    }
    // A copy of another training keeps its link and gets no new entry.
    expect((await auditOf(unrelated.id)).map((entry) => entry.action)).toEqual([
      'training.duplicate',
    ]);
  });

  it('rolls the unlinking back with the delete: no copy entry without the delete', async () => {
    const owner = await caller(['coach']);
    const original = await createTraining(owner);
    const copy = (
      await call('POST', `/api/trainings/${original.id}/duplicate`, owner)
    ).json<TrainingJson>();
    await assign(original.id);

    const response = await call('DELETE', `/api/trainings/${original.id}`, owner);

    expect(response.statusCode).toBe(409);
    expect((await auditOf(copy.id)).map((entry) => entry.action)).toEqual(['training.duplicate']);
  });

  it('answers 409 training_in_use when it has an assignment, changing nothing', async () => {
    const owner = await caller(['coach']);
    const training = await createTraining(owner);
    await assign(training.id);
    const before = await snapshot(training.id);
    const response = await call('DELETE', `/api/trainings/${training.id}`, owner);
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('training_in_use');
    // pt-BR says "treino agendado", never "atribuição" (DEV-181).
    expect(response.json<{ error: { message: string } }>().error.message).toBe(
      'Este treino já está agendado e não pode ser excluído. Exclua os treinos agendados antes.',
    );
    expect(await snapshot(training.id)).toEqual(before);
  });

  it('refuses another coach with 403 and leaves the database unchanged', async () => {
    const training = await createTraining(await caller(['coach']));
    const before = await snapshot(training.id);
    const response = await call('DELETE', `/api/trainings/${training.id}`, await caller(['coach']));
    expect(response.statusCode).toBe(403);
    expect(await snapshot(training.id)).toEqual(before);
  });

  it('lets management delete any training', async () => {
    const training = await createTraining(await caller(['coach']));
    const response = await call(
      'DELETE',
      `/api/trainings/${training.id}`,
      await caller(['management']),
    );
    expect(response.statusCode).toBe(204);
  });

  it('answers 404 for an unknown training', async () => {
    const response = await call('DELETE', `/api/trainings/${MISSING_ID}`, await caller(['coach']));
    expect(response.statusCode).toBe(404);
  });
});

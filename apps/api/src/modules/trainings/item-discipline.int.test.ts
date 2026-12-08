import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  errorOf,
  FEEDBACK_CONTENT,
  feedbackFixtures,
  type Caller,
} from '../../../test/helpers/feedback-fixtures.js';
import { racingCommit } from '../../../test/helpers/lock-race.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  auditLogs,
  disciplines,
  modalities,
  trainingBlocks,
  trainingItemResults,
  trainingItems,
} from '../../db/schema/index.js';

// The discipline an exercise counts for in the records (M7-D20, D21; DEV-233): the link route,
// open after the content lock, and the item field of the content replace.

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let gate: postgres.Sql;
const db = () => connection.db;

/** 12:00 in Rio Verde on Tue 8 December 2026. */
const NOW = new Date('2026-12-08T15:00:00Z');
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const f = feedbackFixtures(db, () => app, 'links');
const { call, caller } = f;

let modalityId: string;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
  gate = postgres(database.url, { max: 3, onnotice: () => undefined });
  const [modality] = await db()
    .insert(modalities)
    .values({ name: 'Velocidade' })
    .returning({ id: modalities.id });
  modalityId = modality!.id;
});

afterAll(async () => {
  await app.close();
  await gate.end({ timeout: 2 });
  await connection.close();
  await database.stop();
});

async function discipline(values: Partial<typeof disciplines.$inferInsert> = {}): Promise<string> {
  const [row] = await db()
    .insert(disciplines)
    .values({
      modalityId,
      name: `Prova ${randomUUID().slice(0, 8)}`,
      measurement: 'time',
      better: 'lower',
      ...values,
    })
    .returning({ id: disciplines.id });
  return row!.id;
}

const link = (trainingId: string, itemId: string, who: Caller | null, disciplineId: unknown) =>
  call('PUT', `/api/trainings/${trainingId}/items/${itemId}/discipline`, who, { disciplineId });
const putContent = (trainingId: string, who: Caller | null, body: object) =>
  call('PUT', `/api/trainings/${trainingId}/content`, who, body);

async function linkOf(itemId: string) {
  const [row] = await db()
    .select({ disciplineId: trainingItems.disciplineId })
    .from(trainingItems)
    .where(eq(trainingItems.id, itemId));
  return row?.disciplineId;
}

/** The links of a training's items, by block position and item position. */
async function linksOf(trainingId: string) {
  const rows = await db()
    .select({
      block: trainingBlocks.position,
      item: trainingItems.position,
      exercise: trainingItems.exercise,
      disciplineId: trainingItems.disciplineId,
    })
    .from(trainingItems)
    .innerJoin(trainingBlocks, eq(trainingBlocks.id, trainingItems.blockId))
    .where(eq(trainingBlocks.trainingId, trainingId))
    .orderBy(asc(trainingBlocks.position), asc(trainingItems.position));
  return rows;
}

const auditFor = (trainingId: string) =>
  db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'training'), eq(auditLogs.entityId, trainingId)))
    .orderBy(asc(auditLogs.id));

/** Everything a refused write could have changed. */
async function snapshot() {
  return {
    items: await db().select().from(trainingItems).orderBy(asc(trainingItems.id)),
    results: await db().select().from(trainingItemResults).orderBy(asc(trainingItemResults.id)),
    audit: await db().select().from(auditLogs).orderBy(asc(auditLogs.id)),
  };
}

/** A training of its owner, assigned today to a group with one member. */
async function scene() {
  const s = await f.scenario('2026-12-08');
  const run100 = await discipline({ distanceM: 100 });
  return { ...s, run100 };
}

/** The member answers: the content is locked from then on (M5-D6). */
async function lockByAnswer(s: Awaited<ReturnType<typeof scene>>) {
  const response = await call(
    'PUT',
    `/api/assignments/${s.assignmentId}/feedback/${s.member.athleteId}`,
    s.member,
    { completed: true, results: [{ itemId: s.items.timed, setNumber: 1, text: '12,5' }] },
  );
  expect(response.statusCode).toBe(200);
}

interface TrainingItemView {
  id: string;
  disciplineId: string | null;
}

describe('PUT /trainings/:id/items/:itemId/discipline (M7-D21)', () => {
  it('lets the owner link an exercise that records a time to a time discipline, audited', async () => {
    const s = await scene();
    const response = await link(s.training.id, s.items.timed, s.coach, s.run100);
    expect(response.statusCode).toBe(200);
    expect(response.json<TrainingItemView>()).toMatchObject({
      id: s.items.timed,
      disciplineId: s.run100,
    });
    expect(await linkOf(s.items.timed)).toBe(s.run100);
    const audits = await auditFor(s.training.id);
    const audit = audits.at(-1)!;
    expect(audit).toMatchObject({
      action: 'training_item.discipline_link',
      actorUserId: s.coach.userId,
    });
    expect(audit.changes).toEqual({
      itemId: { before: s.items.timed, after: s.items.timed },
      disciplineId: { before: null, after: s.run100 },
    });
  });

  it('works on a locked training, for its owner and management, without touching the answer', async () => {
    const s = await scene();
    await lockByAnswer(s);
    const answer = await db().select().from(trainingItemResults);
    expect((await link(s.training.id, s.items.timed, s.coach, s.run100)).statusCode).toBe(200);
    const other = await discipline();
    const management = await caller(['management']);
    expect((await link(s.training.id, s.items.timed, management, other)).statusCode).toBe(200);
    expect(await linkOf(s.items.timed)).toBe(other);
    expect(await db().select().from(trainingItemResults)).toEqual(answer);
    // The content itself stays locked.
    expect((await putContent(s.training.id, s.coach, FEEDBACK_CONTENT)).statusCode).toBe(409);
  });

  it('refuses another coach (403) and the family (404 or 403), even on a locked training: database unchanged', async () => {
    const s = await scene();
    await lockByAnswer(s);
    const before = await snapshot();
    const otherCoach = await link(s.training.id, s.items.timed, await caller(['coach']), s.run100);
    expect(otherCoach.statusCode).toBe(403);
    // The member reads the training (it reaches them) but never edits it.
    expect((await link(s.training.id, s.items.timed, s.member, s.run100)).statusCode).toBe(403);
    const stranger = await f.athleteCaller();
    expect((await link(s.training.id, s.items.timed, stranger, s.run100)).statusCode).toBe(404);
    expect((await link(s.training.id, s.items.timed, null, s.run100)).statusCode).toBe(401);
    expect(await snapshot()).toEqual(before);
  });

  it('clears the link with null, audited', async () => {
    const s = await scene();
    await link(s.training.id, s.items.timed, s.coach, s.run100);
    const response = await link(s.training.id, s.items.timed, s.coach, null);
    expect(response.statusCode).toBe(200);
    expect(await linkOf(s.items.timed)).toBeNull();
    expect((await auditFor(s.training.id)).at(-1)!.changes).toMatchObject({
      disciplineId: { before: s.run100, after: null },
    });
  });

  it('writes and audits nothing when the link is already the one sent', async () => {
    const s = await scene();
    await link(s.training.id, s.items.timed, s.coach, s.run100);
    const before = await snapshot();
    expect((await link(s.training.id, s.items.timed, s.coach, s.run100)).statusCode).toBe(200);
    expect(await snapshot()).toEqual(before);
  });

  it.each([
    [
      'points',
      { measurement: 'points', better: 'higher', kind: 'combined' },
      'discipline_not_linkable',
    ],
    ['a relay', { kind: 'relay' }, 'discipline_not_linkable'],
    [
      'another measurement',
      { measurement: 'distance', better: 'higher' },
      'discipline_measurement_mismatch',
    ],
  ] as const)('refuses %s with 400, database unchanged', async (_name, values, code) => {
    const s = await scene();
    const refused = await discipline(values);
    const before = await snapshot();
    const response = await link(s.training.id, s.items.timed, s.coach, refused);
    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe(code);
    expect(await snapshot()).toEqual(before);
  });

  it('refuses an exercise that records nothing (400 discipline_not_linkable)', async () => {
    const s = await scene();
    const response = await link(s.training.id, s.items.plain, s.coach, s.run100);
    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('discipline_not_linkable');
  });

  it('refuses an inactive discipline (409) and an unknown one (400)', async () => {
    const s = await scene();
    const inactive = await discipline({ active: false });
    const before = await snapshot();
    const response = await link(s.training.id, s.items.timed, s.coach, inactive);
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('discipline_inactive');
    const unknown = await link(s.training.id, s.items.timed, s.coach, UNKNOWN);
    expect(unknown.statusCode).toBe(400);
    expect(errorOf(unknown).code).toBe('discipline_not_found');
    expect(await snapshot()).toEqual(before);
  });

  it('answers 404 for an item of another training and an unknown training', async () => {
    const s = await scene();
    const other = await f.createTraining(s.coach);
    const response = await link(s.training.id, other.items.timed, s.coach, s.run100);
    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('training_item_not_found');
    expect((await link(UNKNOWN, s.items.timed, s.coach, s.run100)).statusCode).toBe(404);
  });

  it('refuses a body without the field (400)', async () => {
    const s = await scene();
    const response = await call(
      'PUT',
      `/api/trainings/${s.training.id}/items/${s.items.timed}/discipline`,
      s.coach,
      {},
    );
    expect(response.statusCode).toBe(400);
  });

  it('shows the link in the training', async () => {
    const s = await scene();
    await link(s.training.id, s.items.timed, s.coach, s.run100);
    const response = await call('GET', `/api/trainings/${s.training.id}`, s.coach);
    const items = response.json<{ blocks: { items: TrainingItemView[] }[] }>().blocks[0]!.items;
    expect(items.map((item) => item.disciplineId)).toEqual([s.run100, null, null]);
  });

  it('checks the measurement as a change of the discipline being committed leaves it', async () => {
    const s = await scene();
    const response = await racingCommit(
      gate,
      (sql) => sql`
        update disciplines set measurement = 'distance', better = 'higher', distance_m = null
        where id = ${s.run100}
      `,
      () => link(s.training.id, s.items.timed, s.coach, s.run100),
    );
    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('discipline_measurement_mismatch');
    expect(await linkOf(s.items.timed)).toBeNull();
  });
});

describe('PUT /trainings/:id/content: the item discipline (M7-D21)', () => {
  const timedItem = {
    position: 1,
    exercise: 'Tiros de 100 m',
    sets: 4,
    recordsResult: true,
    resultMeasurement: 'time',
  };
  const jumpItem = {
    position: 2,
    exercise: 'Salto em distância',
    recordsResult: true,
    resultMeasurement: 'distance',
  };
  const content = (...items: object[]) => ({
    mode: 'prescribed',
    blocks: [{ kind: 'main', position: 1, items }],
  });

  it('stores the discipline sent with an item', async () => {
    const s = await scene();
    const response = await putContent(
      s.training.id,
      s.coach,
      content({ ...timedItem, disciplineId: s.run100 }),
    );
    expect(response.statusCode).toBe(200);
    expect((await linksOf(s.training.id)).map((row) => row.disciplineId)).toEqual([s.run100]);
  });

  it.each([
    [
      'points',
      { measurement: 'points', better: 'higher', kind: 'combined' },
      400,
      'discipline_not_linkable',
    ],
    ['a relay', { kind: 'relay' }, 400, 'discipline_not_linkable'],
    [
      'another measurement',
      { measurement: 'distance', better: 'higher' },
      400,
      'discipline_measurement_mismatch',
    ],
    ['an inactive discipline', { active: false }, 409, 'discipline_inactive'],
  ] as const)('refuses %s, database unchanged', async (_name, values, status, code) => {
    const s = await scene();
    const refused = await discipline(values);
    const before = await snapshot();
    const response = await putContent(
      s.training.id,
      s.coach,
      content({ ...timedItem, disciplineId: refused }),
    );
    expect(response.statusCode).toBe(status);
    expect(errorOf(response).code).toBe(code);
    expect(await snapshot()).toEqual(before);
  });

  it('refuses an unknown discipline (400) and one on an item that records nothing (400)', async () => {
    const s = await scene();
    const before = await snapshot();
    const unknown = await putContent(
      s.training.id,
      s.coach,
      content({ ...timedItem, disciplineId: UNKNOWN }),
    );
    expect(unknown.statusCode).toBe(400);
    expect(errorOf(unknown).code).toBe('discipline_not_found');
    const plain = await putContent(
      s.training.id,
      s.coach,
      content({ position: 1, exercise: 'Educativo', disciplineId: s.run100 }),
    );
    expect(plain.statusCode).toBe(400);
    expect(await snapshot()).toEqual(before);
  });

  it('keeps the stored link of an item sent without the field, even after a move (the editor before DEV-241)', async () => {
    const s = await scene();
    const jump = await discipline({ measurement: 'distance', better: 'higher' });
    await link(s.training.id, s.items.timed, s.coach, s.run100);
    await link(s.training.id, s.items.jump, s.coach, jump);
    // What today's editor sends: no disciplineId; the jump moved first, the plain item dropped.
    const response = await putContent(
      s.training.id,
      s.coach,
      content({ ...jumpItem, position: 1 }, { ...timedItem, position: 2, sets: 6 }),
    );
    expect(response.statusCode).toBe(200);
    expect(await linksOf(s.training.id)).toEqual([
      expect.objectContaining({ exercise: 'Salto em distância', disciplineId: jump }),
      expect.objectContaining({ exercise: 'Tiros de 100 m', disciplineId: s.run100 }),
    ]);
  });

  it('keeps no link when the exercise or what it measures changed, and clears it on null', async () => {
    const s = await scene();
    await link(s.training.id, s.items.timed, s.coach, s.run100);
    const renamed = await putContent(
      s.training.id,
      s.coach,
      content({ ...timedItem, exercise: 'Tiros de 200 m' }),
    );
    expect(renamed.statusCode).toBe(200);
    expect((await linksOf(s.training.id)).map((row) => row.disciplineId)).toEqual([null]);

    await putContent(s.training.id, s.coach, content({ ...timedItem, disciplineId: s.run100 }));
    const cleared = await putContent(
      s.training.id,
      s.coach,
      content({ ...timedItem, disciplineId: null }),
    );
    expect(cleared.statusCode).toBe(200);
    expect((await linksOf(s.training.id)).map((row) => row.disciplineId)).toEqual([null]);
  });

  it.each([
    ['at another distance', [{ ...timedItem, distance: '200 m' }], 'main', [null]],
    ['in another kind of block', [timedItem], 'warmup', [null]],
    ['repeated, only once', [timedItem, { ...timedItem, position: 2 }], 'main', ['kept', null]],
  ] as const)(
    'gives a stored link only to its own exercise: %s',
    async (_name, items, kind, expected) => {
      const s = await scene();
      await link(s.training.id, s.items.timed, s.coach, s.run100);
      const response = await putContent(s.training.id, s.coach, {
        mode: 'prescribed',
        blocks: [{ kind, position: 1, items }],
      });
      expect(response.statusCode).toBe(200);
      expect((await linksOf(s.training.id)).map((row) => row.disciplineId)).toEqual(
        expected.map((value) => (value === 'kept' ? s.run100 : value)),
      );
    },
  );

  it('checks a sent discipline as a change being committed leaves it', async () => {
    const s = await scene();
    const response = await racingCommit(
      gate,
      (sql) => sql`
        update disciplines set measurement = 'distance', better = 'higher', distance_m = null
        where id = ${s.run100}
      `,
      () => putContent(s.training.id, s.coach, content({ ...timedItem, disciplineId: s.run100 })),
    );
    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('discipline_measurement_mismatch');
  });
});

import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures } from '../../../test/helpers/feedback-fixtures.js';
import { racingCommit } from '../../../test/helpers/lock-race.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  trainingAssignments,
  trainingBlocks,
  trainingItems,
  trainings,
} from '../../db/schema/index.js';

// DEV-183: the writes that read a training to copy it or to point an assignment at it (duplicate,
// customize, assign) share-lock it, so a content replace or a delete in flight is waited for.
// Each test holds the other transaction open (not committed), starts the request, proves the
// request waits on a lock, then commits and checks what the request saw.

const NOW = new Date('2026-12-01T15:00:00Z');
const DATE = '2026-12-03';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let gate: postgres.Sql;
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'copy-locks');
const { call, caller, scenario, createTraining, createGroup } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  gate = postgres(database.url, { max: 3, onnotice: () => undefined });
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
});

afterAll(async () => {
  await app.close();
  await gate.end({ timeout: 2 });
  await connection.close();
  await database.stop();
});

/** What `PUT /trainings/:id/content` does, held open: the row lock, then delete and insert. */
async function replaceContent(sql: postgres.ReservedSql, trainingId: string) {
  await sql`select id from trainings where id = ${trainingId} for update`;
  await sql`
    delete from training_items
    where block_id in (select id from training_blocks where training_id = ${trainingId})
  `;
  await sql`delete from training_blocks where training_id = ${trainingId}`;
  const [block] = await sql<{ id: string }[]>`
    insert into training_blocks (training_id, kind, position)
    values (${trainingId}, 'warmup', 1) returning id
  `;
  await sql`
    insert into training_items (block_id, position, exercise)
    values (${block!.id}, 1, 'Trote leve')
  `;
}

/** What `DELETE /trainings/:id` does, held open: the row lock, the content, then the row. */
async function deleteTraining(sql: postgres.ReservedSql, trainingId: string) {
  await sql`select id from trainings where id = ${trainingId} for update`;
  await sql`
    delete from training_items
    where block_id in (select id from training_blocks where training_id = ${trainingId})
  `;
  await sql`delete from training_blocks where training_id = ${trainingId}`;
  await sql`delete from trainings where id = ${trainingId}`;
}

/** The blocks of a training with their exercises, by position. */
async function contentOf(trainingId: string) {
  const blocks = await db()
    .select()
    .from(trainingBlocks)
    .where(eq(trainingBlocks.trainingId, trainingId))
    .orderBy(asc(trainingBlocks.position));
  return Promise.all(
    blocks.map(async (block) => ({
      kind: block.kind,
      exercises: (
        await db()
          .select({ exercise: trainingItems.exercise })
          .from(trainingItems)
          .where(eq(trainingItems.blockId, block.id))
          .orderBy(asc(trainingItems.position))
      ).map((item) => item.exercise),
    })),
  );
}

const REPLACED = [{ kind: 'warmup', exercises: ['Trote leve'] }];

describe('duplicate and a content replace in flight', () => {
  it('waits for the replace and copies the new content, whole', async () => {
    const coach = await caller(['coach']);
    const training = await createTraining(coach);

    const response = await racingCommit(
      gate,
      (sql) => replaceContent(sql, training.id),
      () => call('POST', `/api/trainings/${training.id}/duplicate`, coach),
    );

    expect(response.statusCode).toBe(201);
    const copyId = response.json<{ id: string }>().id;
    expect(await contentOf(copyId)).toEqual(REPLACED);
  });

  it('waits for a delete in flight and answers 404, copying nothing', async () => {
    const coach = await caller(['coach']);
    const training = await createTraining(coach);
    const before = await db().select({ id: trainings.id }).from(trainings);

    const response = await racingCommit(
      gate,
      (sql) => deleteTraining(sql, training.id),
      () => call('POST', `/api/trainings/${training.id}/duplicate`, coach),
    );

    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('training_not_found');
    expect(await db().select({ id: trainings.id }).from(trainings)).toHaveLength(before.length - 1);
  });
});

describe('customize and a content replace in flight', () => {
  it('waits for the replace and gives the athlete a copy of the new content, whole', async () => {
    const { coach, member, training, assignmentId } = await scenario(DATE);

    const response = await racingCommit(
      gate,
      (sql) => replaceContent(sql, training.id),
      () =>
        call('POST', `/api/assignments/${assignmentId}/customize`, coach, {
          athleteId: member.athleteId,
        }),
    );

    expect(response.statusCode).toBe(201);
    const copyId = response.json<{ trainingId: string }>().trainingId;
    expect(await contentOf(copyId)).toEqual(REPLACED);
  });
});

describe('assign and a delete in flight', () => {
  it('waits for the delete and answers 404 training_not_found, not 500', async () => {
    const coach = await caller(['coach']);
    const groupId = await createGroup(coach);
    const training = await createTraining(coach);

    const response = await racingCommit(
      gate,
      (sql) => deleteTraining(sql, training.id),
      () =>
        call('POST', `/api/trainings/${training.id}/assignments`, coach, { groupId, date: DATE }),
    );

    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('training_not_found');
    expect(
      await db()
        .select()
        .from(trainingAssignments)
        .where(eq(trainingAssignments.trainingId, training.id)),
    ).toEqual([]);
  });

  it('still assigns when no delete is in flight', async () => {
    const coach = await caller(['coach']);
    const groupId = await createGroup(coach);
    const training = await createTraining(coach);

    const response = await call('POST', `/api/trainings/${training.id}/assignments`, coach, {
      groupId,
      date: DATE,
    });

    expect(response.statusCode).toBe(201);
  });
});

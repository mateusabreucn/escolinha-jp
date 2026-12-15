import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { feedbackFixtures } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { auditLogs, trainingFeedbacks, trainingItemResults } from '../../db/schema/index.js';

// Audit of an edited answer (DEV-317, M10 decision D1): changing an existing answer writes one
// `feedback.update` row with the values before and after, results included; a first answer and a
// repeated identical answer write nothing. Pain location and the comment are health-adjacent and
// stay redacted (M5-D14). "Today" is 2026-12-01 in Rio Verde.

const NOW = new Date('2026-12-01T15:00:00Z');
const TODAY = '2026-12-01';
const PAIN = 'joelho-esquerdo-xyz';
const PAIN_AFTER = 'tornozelo-direito-xyz';
const SECRET_COMMENT = 'comentario-sigiloso-abc';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'feedback-audit');
const { call, caller, athleteCaller, guardianOf, createAthlete, scenario } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    now: () => NOW,
  });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

// Helpers

const feedbackUrl = (assignmentId: string, athleteId: string) =>
  `/api/assignments/${assignmentId}/feedback/${athleteId}`;

async function feedbackIdOf(assignmentId: string, athleteId: string) {
  const [row] = await db()
    .select({ id: trainingFeedbacks.id })
    .from(trainingFeedbacks)
    .where(
      and(
        eq(trainingFeedbacks.assignmentId, assignmentId),
        eq(trainingFeedbacks.athleteId, athleteId),
      ),
    );
  expect(row?.id).toBeDefined();
  return row!.id;
}

/** The audit rows of one answer, oldest first (the database is shared by every test). */
async function feedbackAudit(feedbackId: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'feedback'), eq(auditLogs.entityId, feedbackId)))
    .orderBy(asc(auditLogs.id));
}

interface AuditedResult {
  itemId: string;
  setNumber: number;
  text: string;
}

/** Results in a stable order, so a test does not depend on the order of random item ids. */
const sortedResults = (results: AuditedResult[]) =>
  [...results].sort((a, b) => a.itemId.localeCompare(b.itemId) || a.setNumber - b.setNumber);

const resultsChange = (entry: { changes: unknown } | undefined) => {
  const change = (
    entry?.changes as Record<string, { before: AuditedResult[]; after: AuditedResult[] }>
  ).results;
  return { before: sortedResults(change!.before), after: sortedResults(change!.after) };
};

async function auditCount() {
  return (await db().select({ id: auditLogs.id }).from(auditLogs)).length;
}

async function storedResults(feedbackId: string) {
  return db()
    .select()
    .from(trainingItemResults)
    .where(eq(trainingItemResults.feedbackId, feedbackId))
    .orderBy(asc(trainingItemResults.itemId), asc(trainingItemResults.setNumber));
}

// Tests

describe('audit of an edited answer (DEV-317)', () => {
  it('records one feedback.update with the values before and after, results included', async () => {
    const { member, assignmentId, items } = await scenario(TODAY);
    const url = feedbackUrl(assignmentId, member.athleteId);
    const first = await call('PUT', url, member, {
      completed: true,
      rpe: 6,
      mood: 'good',
      hasPain: true,
      painLocation: PAIN,
      comment: SECRET_COMMENT,
      results: [
        { itemId: items.timed, setNumber: 1, text: '14"2' },
        { itemId: items.timed, setNumber: 2, text: '14,5' },
      ],
    });
    expect(first.statusCode).toBe(200);
    const feedbackId = await feedbackIdOf(assignmentId, member.athleteId);
    expect(await feedbackAudit(feedbackId)).toHaveLength(0);

    const second = await call('PUT', url, member, {
      completed: true,
      rpe: 8,
      mood: 'good',
      hasPain: true,
      painLocation: PAIN_AFTER,
      comment: SECRET_COMMENT,
      results: [
        { itemId: items.timed, setNumber: 1, text: '14"2' },
        { itemId: items.timed, setNumber: 2, text: '15' },
        { itemId: items.jump, setNumber: 1, text: '5,20m' },
      ],
    });
    expect(second.statusCode).toBe(200);

    const entries = await feedbackAudit(feedbackId);
    expect(entries).toHaveLength(1);
    const [entry] = entries;
    expect(entry).toMatchObject({
      action: 'feedback.update',
      entity: 'feedback',
      entityId: feedbackId,
      actorUserId: member.userId,
    });
    const changes = entry!.changes as Record<string, unknown>;
    expect(Object.keys(changes).sort()).toEqual(['painLocation', 'results', 'rpe']);
    expect(changes.rpe).toEqual({ before: 6, after: 8 });
    expect(changes.painLocation).toEqual({ redacted: true });
    expect(resultsChange(entry)).toEqual({
      before: sortedResults([
        { itemId: items.timed, setNumber: 1, text: '14"2' },
        { itemId: items.timed, setNumber: 2, text: '14,5' },
      ]),
      after: sortedResults([
        { itemId: items.timed, setNumber: 1, text: '14"2' },
        { itemId: items.timed, setNumber: 2, text: '15' },
        { itemId: items.jump, setNumber: 1, text: '5,20m' },
      ]),
    });
    const text = JSON.stringify(entry);
    expect(text).not.toContain(PAIN);
    expect(text).not.toContain(PAIN_AFTER);
    expect(text).not.toContain(SECRET_COMMENT);
  });

  it('keeps the comment redacted too, and records emptied results as an empty list', async () => {
    const { member, assignmentId, items } = await scenario(TODAY);
    const url = feedbackUrl(assignmentId, member.athleteId);
    await call('PUT', url, member, {
      completed: true,
      comment: SECRET_COMMENT,
      results: [{ itemId: items.timed, setNumber: 1, text: '14"2' }],
    });

    const response = await call('PUT', url, member, {
      completed: false,
      comment: `${SECRET_COMMENT}-2`,
      results: [],
    });
    expect(response.statusCode).toBe(200);

    const [entry] = await feedbackAudit(await feedbackIdOf(assignmentId, member.athleteId));
    const changes = entry!.changes as Record<string, unknown>;
    expect(changes.completed).toEqual({ before: true, after: false });
    expect(changes.comment).toEqual({ redacted: true });
    expect(changes.results).toEqual({
      before: [{ itemId: items.timed, setNumber: 1, text: '14"2' }],
      after: [],
    });
    expect(JSON.stringify(entry)).not.toContain(SECRET_COMMENT);
  });

  it('names the guardian as the actor when a guardian edits', async () => {
    const { member, assignmentId } = await scenario(TODAY);
    const guardian = await guardianOf(member.athleteId);
    const url = feedbackUrl(assignmentId, member.athleteId);
    await call('PUT', url, member, { completed: true, rpe: 5 });

    const response = await call('PUT', url, guardian, { completed: true, rpe: 9 });
    expect(response.statusCode).toBe(200);

    const [entry, ...more] = await feedbackAudit(
      await feedbackIdOf(assignmentId, member.athleteId),
    );
    expect(more).toHaveLength(0);
    expect(entry?.actorUserId).toBe(guardian.userId);
    expect(entry?.changes).toEqual({ rpe: { before: 5, after: 9 } });
  });

  it('writes no audit row for a first answer', async () => {
    const { member, assignmentId, items } = await scenario(TODAY);
    const before = await auditCount();

    const response = await call('PUT', feedbackUrl(assignmentId, member.athleteId), member, {
      completed: true,
      rpe: 7,
      results: [{ itemId: items.timed, setNumber: 1, text: '14"2' }],
    });

    expect(response.statusCode).toBe(200);
    expect(await auditCount()).toBe(before);
    expect(await feedbackAudit(await feedbackIdOf(assignmentId, member.athleteId))).toHaveLength(0);
  });

  it('writes no audit row when the same answer is sent again', async () => {
    const { member, assignmentId, items } = await scenario(TODAY);
    const url = feedbackUrl(assignmentId, member.athleteId);
    const answer = {
      completed: true,
      rpe: 7,
      hasPain: true,
      painLocation: PAIN,
      comment: SECRET_COMMENT,
      results: [
        { itemId: items.timed, setNumber: 1, text: '14"2' },
        { itemId: items.timed, setNumber: 2, text: '14,5' },
      ],
    };
    await call('PUT', url, member, answer);
    const feedbackId = await feedbackIdOf(assignmentId, member.athleteId);
    const resultsBefore = await storedResults(feedbackId);
    const auditBefore = await auditCount();

    const again = await call('PUT', url, member, answer);
    // The marks written another way and in another order are still the same answer.
    const reordered = await call('PUT', url, member, {
      ...answer,
      results: [
        { itemId: items.timed, setNumber: 2, text: '14,5' },
        { itemId: items.timed, setNumber: 1, text: '14"2' },
      ],
    });

    expect(again.statusCode).toBe(200);
    expect(reordered.statusCode).toBe(200);
    expect(await auditCount()).toBe(auditBefore);
    expect(
      (await storedResults(feedbackId)).map((r) => [r.itemId, r.setNumber, r.resultText]),
    ).toEqual(resultsBefore.map((r) => [r.itemId, r.setNumber, r.resultText]));
  });

  it('writes one audit row per edit, each with its own before and after', async () => {
    const { member, assignmentId } = await scenario(TODAY);
    const url = feedbackUrl(assignmentId, member.athleteId);
    await call('PUT', url, member, { completed: true, rpe: 3 });
    await call('PUT', url, member, { completed: true, rpe: 4 });
    await call('PUT', url, member, { completed: true, rpe: 4 });
    await call('PUT', url, member, { completed: true, rpe: 5 });

    const entries = await feedbackAudit(await feedbackIdOf(assignmentId, member.athleteId));
    expect(entries.map((entry) => entry.changes)).toEqual([
      { rpe: { before: 3, after: 4 } },
      { rpe: { before: 4, after: 5 } },
    ]);
  });

  it('refuses an outsider and writes nothing, audit included', async () => {
    const { member, coach, assignmentId } = await scenario(TODAY);
    const url = feedbackUrl(assignmentId, member.athleteId);
    await call('PUT', url, member, { completed: true, rpe: 5 });
    const feedbackId = await feedbackIdOf(assignmentId, member.athleteId);
    const auditBefore = await auditCount();
    const resultsBefore = await storedResults(feedbackId);
    const [rowBefore] = await db()
      .select()
      .from(trainingFeedbacks)
      .where(eq(trainingFeedbacks.id, feedbackId));

    const statuses: number[] = [];
    for (const who of [
      await athleteCaller(),
      await guardianOf(await createAthlete()),
      await caller(['coach']),
      coach,
      await caller(['management']),
    ]) {
      const response = await call('PUT', url, who, { completed: false, rpe: 9 });
      statuses.push(response.statusCode);
    }

    expect(statuses).toEqual([404, 404, 404, 403, 403]);
    expect(await auditCount()).toBe(auditBefore);
    expect(await storedResults(feedbackId)).toEqual(resultsBefore);
    const [rowAfter] = await db()
      .select()
      .from(trainingFeedbacks)
      .where(eq(trainingFeedbacks.id, feedbackId));
    expect(rowAfter).toEqual(rowBefore);
  });
});

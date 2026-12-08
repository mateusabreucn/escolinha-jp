import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { racingCommit } from '../../../test/helpers/lock-race.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  auditLogs,
  people,
  trainingFeedbacks,
  trainingItemResults,
  trainingMarkReviews,
} from '../../db/schema/index.js';

// Staff reviews of training marks (M7 spec §5 Marks, M7-D22; DEV-233): staff never write the
// athlete's answer; a review keyed by the repetition applies while its value is the one reviewed.

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let gate: postgres.Sql;
const db = () => connection.db;

/** 12:00 in Rio Verde on Tue 8 December 2026. */
const NOW = new Date('2026-12-08T15:00:00Z');
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const f = feedbackFixtures(db, () => app, 'reviews');
const { call, caller } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
  gate = postgres(database.url, { max: 3, onnotice: () => undefined });
});

afterAll(async () => {
  await app.close();
  await gate.end({ timeout: 2 });
  await connection.close();
  await database.stop();
});

const answer = (assignmentId: string, member: Caller & { athleteId: string }, texts: string[]) =>
  call('PUT', `/api/assignments/${assignmentId}/feedback/${member.athleteId}`, member, {
    completed: true,
    results: texts.map((text, index) => ({
      itemId: itemsOf.get(assignmentId)!,
      setNumber: index + 1,
      text,
    })),
  });

/** The timed item of each scenario's training, by assignment. */
const itemsOf = new Map<string, string>();

/**
 * A group coach, a member who answered the training of today: 12"50 and 12"80 on the timed
 * item (4 sets), and the answer's id.
 */
async function scene() {
  const s = await f.scenario('2026-12-08');
  itemsOf.set(s.assignmentId, s.items.timed);
  const answered = await answer(s.assignmentId, s.member, ['12,5', '12,8']);
  expect(answered.statusCode).toBe(200);
  const [feedback] = await db()
    .select({ id: trainingFeedbacks.id })
    .from(trainingFeedbacks)
    .where(eq(trainingFeedbacks.assignmentId, s.assignmentId));
  return { ...s, feedbackId: feedback!.id };
}

const url = (feedbackId: string, itemId: string, setNumber: number | string) =>
  `/api/feedback/${feedbackId}/items/${itemId}/sets/${setNumber}/review`;
const review = (
  feedbackId: string,
  itemId: string,
  setNumber: number | string,
  who: Caller | null,
  body: object,
) => call('PUT', url(feedbackId, itemId, setNumber), who, body);
const undo = (feedbackId: string, itemId: string, setNumber: number, who: Caller | null) =>
  call('DELETE', url(feedbackId, itemId, setNumber), who);

const EXCLUDE = { action: 'exclude', reason: 'Cronometragem errada', expectedValue: 12_500 };
const CORRECT = {
  action: 'correct',
  mark: '13,1',
  reason: 'Tempo anotado errado',
  expectedValue: 12_500,
};

const results = () => db().select().from(trainingItemResults).orderBy(asc(trainingItemResults.id));

async function reviewOf(feedbackId: string, itemId: string, setNumber: number) {
  const [row] = await db()
    .select()
    .from(trainingMarkReviews)
    .where(
      and(
        eq(trainingMarkReviews.feedbackId, feedbackId),
        eq(trainingMarkReviews.itemId, itemId),
        eq(trainingMarkReviews.setNumber, setNumber),
      ),
    );
  return row;
}

const auditFor = (feedbackId: string) =>
  db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'training_mark_review'), eq(auditLogs.entityId, feedbackId)))
    .orderBy(asc(auditLogs.id));

/** Everything a refused write could have changed. */
async function snapshot() {
  return {
    results: await results(),
    feedbacks: await db().select().from(trainingFeedbacks).orderBy(asc(trainingFeedbacks.id)),
    reviews: await db()
      .select()
      .from(trainingMarkReviews)
      .orderBy(asc(trainingMarkReviews.feedbackId), asc(trainingMarkReviews.setNumber)),
    audit: await db()
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entity, 'training_mark_review'))
      .orderBy(asc(auditLogs.id)),
  };
}

interface Review {
  feedbackId: string;
  itemId: string;
  setNumber: number;
  action: string;
  originalValue: number;
  correctedMark: string | null;
  correctedValue: number | null;
  reason: string;
  reviewedAt: string;
}

describe('PUT /feedback/:feedbackId/items/:itemId/sets/:setNumber/review (M7-D22)', () => {
  it('lets a coach of the athlete exclude a repetition without touching the answer', async () => {
    const { coach, feedbackId, items } = await scene();
    const before = await results();
    const response = await review(feedbackId, items.timed, 1, coach, EXCLUDE);
    expect(response.statusCode).toBe(200);
    expect(response.json<Review>()).toMatchObject({
      feedbackId,
      itemId: items.timed,
      setNumber: 1,
      action: 'exclude',
      originalValue: 12_500,
      correctedMark: null,
      correctedValue: null,
      reason: 'Cronometragem errada',
    });
    // The answer as the athlete typed it: same rows, ids included.
    expect(await results()).toEqual(before);
    expect(await reviewOf(feedbackId, items.timed, 1)).toMatchObject({
      action: 'exclude',
      originalValue: '12500',
      reviewedBy: coach.userId,
    });
  });

  it('lets management correct a repetition: the corrected mark beside the original', async () => {
    const { feedbackId, items } = await scene();
    const before = await results();
    const response = await review(
      feedbackId,
      items.timed,
      1,
      await caller(['management']),
      CORRECT,
    );
    expect(response.statusCode).toBe(200);
    expect(response.json<Review>()).toMatchObject({
      action: 'correct',
      originalValue: 12_500,
      correctedMark: '13,1',
      correctedValue: 13_100,
    });
    expect(await results()).toEqual(before);
  });

  it('audits the review with the repetition, the action and the values', async () => {
    const { coach, feedbackId, items, member } = await scene();
    await review(feedbackId, items.timed, 1, coach, CORRECT);
    const [audit] = await auditFor(feedbackId);
    expect(audit).toMatchObject({ action: 'training_mark.review', actorUserId: coach.userId });
    expect(audit!.changes).toEqual({
      athleteId: { before: null, after: member.athleteId },
      itemId: { before: null, after: items.timed },
      setNumber: { before: null, after: 1 },
      action: { before: null, after: 'correct' },
      originalValue: { before: null, after: 12_500 },
      correctedMark: { before: null, after: '13,1' },
      correctedValue: { before: null, after: 13_100 },
      reason: { before: null, after: 'Tempo anotado errado' },
    });
  });

  it('replaces a review of the same repetition, audited with before and after', async () => {
    const { coach, feedbackId, items } = await scene();
    await review(feedbackId, items.timed, 1, coach, EXCLUDE);
    const response = await review(feedbackId, items.timed, 1, coach, CORRECT);
    expect(response.statusCode).toBe(200);
    expect((await reviewOf(feedbackId, items.timed, 1))?.action).toBe('correct');
    const audits = await auditFor(feedbackId);
    expect(audits).toHaveLength(2);
    expect(audits[1]!.changes).toMatchObject({ action: { before: 'exclude', after: 'correct' } });
  });

  it('answers 409 training_mark_changed when the value is not the one the reviewer saw', async () => {
    const { coach, feedbackId, items } = await scene();
    const before = await snapshot();
    const response = await review(feedbackId, items.timed, 2, coach, EXCLUDE);
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('training_mark_changed');
    // A repetition the athlete left empty has no value to review.
    const empty = await review(feedbackId, items.timed, 3, coach, EXCLUDE);
    expect(empty.statusCode).toBe(409);
    expect(errorOf(empty).code).toBe('training_mark_changed');
    expect(await snapshot()).toEqual(before);
  });

  it('lets the review lapse when the family changes that value, and keeps it for the staff screen', async () => {
    const { coach, feedbackId, items, assignmentId, member } = await scene();
    await review(feedbackId, items.timed, 1, coach, EXCLUDE);
    // The family answers again: the result rows are deleted and inserted anew (M7-D22).
    expect((await answer(assignmentId, member, ['12,6', '12,8'])).statusCode).toBe(200);
    const stored = await reviewOf(feedbackId, items.timed, 1);
    expect(stored).toMatchObject({ action: 'exclude', originalValue: '12500' });
    const [current] = await db()
      .select()
      .from(trainingItemResults)
      .where(
        and(eq(trainingItemResults.feedbackId, feedbackId), eq(trainingItemResults.setNumber, 1)),
      );
    expect(current!.resultValue).toBe('12600');
    // A review made on the old value is refused; one on the new value replaces it.
    const stale = await review(feedbackId, items.timed, 1, coach, CORRECT);
    expect(stale.statusCode).toBe(409);
    const fresh = await review(feedbackId, items.timed, 1, coach, {
      ...CORRECT,
      expectedValue: 12_600,
    });
    expect(fresh.statusCode).toBe(200);
    expect(fresh.json<Review>().originalValue).toBe(12_600);
  });

  it('answers 400 invalid_mark to a correction that is not a mark of the item, database unchanged', async () => {
    const { coach, feedbackId, items } = await scene();
    const before = await snapshot();
    const response = await review(feedbackId, items.timed, 1, coach, {
      ...CORRECT,
      mark: 'rápido',
    });
    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('invalid_mark');
    expect(await snapshot()).toEqual(before);
  });

  it.each([
    [{ action: 'exclude', mark: '13,1', reason: 'x', expectedValue: 12_500 }],
    [{ action: 'correct', reason: 'x', expectedValue: 12_500 }],
    [{ action: 'exclude', reason: '', expectedValue: 12_500 }],
    [{ action: 'exclude', reason: 'x'.repeat(301), expectedValue: 12_500 }],
    [{ action: 'exclude', reason: 'x' }],
  ])('refuses the body %o with 400', async (body) => {
    const { coach, feedbackId, items } = await scene();
    expect((await review(feedbackId, items.timed, 1, coach, body)).statusCode).toBe(400);
  });

  it('refuses the family (403) and a coach of another athlete (404): database unchanged', async () => {
    const { feedbackId, items, member } = await scene();
    const guardian = await f.guardianOf(member.athleteId);
    const before = await snapshot();
    for (const who of [member, guardian]) {
      const response = await review(feedbackId, items.timed, 1, who, EXCLUDE);
      expect(response.statusCode).toBe(403);
    }
    const stranger = await review(feedbackId, items.timed, 1, await caller(['coach']), EXCLUDE);
    expect(stranger.statusCode).toBe(404);
    expect(errorOf(stranger).code).toBe('training_mark_not_found');
    const other = await f.athleteCaller();
    expect((await review(feedbackId, items.timed, 1, other, EXCLUDE)).statusCode).toBe(404);
    expect((await review(feedbackId, items.timed, 1, null, EXCLUDE)).statusCode).toBe(401);
    expect(await snapshot()).toEqual(before);
  });

  it('answers 404 for an unknown answer, an item of another training, a plain item and a set beyond the item', async () => {
    const { coach, feedbackId, items } = await scene();
    const otherTraining = await f.createTraining(coach);
    const before = await snapshot();
    for (const [answerId, itemId, setNumber] of [
      [UNKNOWN, items.timed, 1],
      [feedbackId, otherTraining.items.timed, 1],
      [feedbackId, items.plain, 1],
      [feedbackId, items.timed, 5],
    ] as const) {
      const response = await review(answerId, itemId, setNumber, coach, EXCLUDE);
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('training_mark_not_found');
    }
    expect((await review(feedbackId, items.timed, 0, coach, EXCLUDE)).statusCode).toBe(400);
    expect(await snapshot()).toEqual(before);
  });

  it('answers 404 when the athlete person was deleted (M6-D25)', async () => {
    const { coach, feedbackId, items, member } = await scene();
    const [row] = await db()
      .select({ personId: athletes.personId })
      .from(athletes)
      .where(eq(athletes.id, member.athleteId));
    await db().update(people).set({ deletedAt: NOW }).where(eq(people.id, row!.personId));
    const before = await snapshot();
    const response = await review(feedbackId, items.timed, 1, await caller(['admin']), EXCLUDE);
    expect(response.statusCode).toBe(404);
    expect(await snapshot()).toEqual(before);
    expect(coach).toBeDefined();
  });
});

describe('DELETE /feedback/:feedbackId/items/:itemId/sets/:setNumber/review (M7-D22)', () => {
  it('undoes a review, audited with what it removed, and leaves the answer alone', async () => {
    const { coach, feedbackId, items } = await scene();
    await review(feedbackId, items.timed, 1, coach, EXCLUDE);
    const before = await results();
    const response = await undo(feedbackId, items.timed, 1, coach);
    expect(response.statusCode).toBe(204);
    expect(await reviewOf(feedbackId, items.timed, 1)).toBeUndefined();
    expect(await results()).toEqual(before);
    const audits = await auditFor(feedbackId);
    expect(audits[1]).toMatchObject({ action: 'training_mark.review_remove' });
    expect(audits[1]!.changes).toMatchObject({
      action: { before: 'exclude', after: null },
      originalValue: { before: 12_500, after: null },
    });
  });

  it('answers 404 when there is no review to undo', async () => {
    const { coach, feedbackId, items } = await scene();
    const response = await undo(feedbackId, items.timed, 1, coach);
    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('training_mark_review_not_found');
  });

  it('refuses the family (403), a coach of another athlete (404) and no session (401)', async () => {
    const { coach, feedbackId, items, member } = await scene();
    await review(feedbackId, items.timed, 1, coach, EXCLUDE);
    const before = await snapshot();
    expect((await undo(feedbackId, items.timed, 1, member)).statusCode).toBe(403);
    expect((await undo(feedbackId, items.timed, 1, await caller(['coach']))).statusCode).toBe(404);
    expect((await undo(feedbackId, items.timed, 1, null)).statusCode).toBe(401);
    expect(await snapshot()).toEqual(before);
  });
});

describe('training mark reviews: locks', () => {
  it('waits for an answer being replaced and then refuses the old value (409)', async () => {
    const { coach, feedbackId, items } = await scene();
    const response = await racingCommit(
      gate,
      async (sql) => {
        // What an answer replacement does: lock the answer, then rewrite its results.
        await sql`select id from training_feedbacks where id = ${feedbackId} for update`;
        await sql`
          update training_item_results set result_text = '12"60', result_value = 12600
          where feedback_id = ${feedbackId} and set_number = 1
        `;
      },
      () => review(feedbackId, items.timed, 1, coach, EXCLUDE),
    );
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('training_mark_changed');
    expect(await reviewOf(feedbackId, items.timed, 1)).toBeUndefined();
  });
});

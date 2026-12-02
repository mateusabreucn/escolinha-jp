import { Writable } from 'node:stream';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  auditLogs,
  feedbackCommentReads,
  trainingAssignmentExclusions,
  trainingFeedbackComments,
  trainingFeedbacks,
  trainingItemResults,
} from '../../db/schema/index.js';

// Feedback (M5 spec §5, M5-D7, D12, D13, D14, D18, D22, D23). "Today" is 2026-12-01 in Rio
// Verde, in ISO week 2026-W49 (30 November to 6 December).

const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const NOW = new Date('2026-12-01T15:00:00Z');
const WEEK = '2026-W49';
const TODAY = '2026-12-01';
const TOMORROW = '2026-12-02';
const PAIN = 'joelho-esquerdo-xyz';
const SECRET_COMMENT = 'comentario-sigiloso-abc';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const logLines: string[] = [];
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'feedback');
const { call, caller, athleteCaller, guardianOf, createAthlete, addMember, scenario } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url, { logLevel: 'debug' }),
    db: connection.db,
    now: () => NOW,
    logStream: new Writable({
      write(chunk: Buffer, _encoding, done) {
        logLines.push(chunk.toString('utf8'));
        done();
      },
    }),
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
const commentsUrl = (assignmentId: string, athleteId: string) =>
  `${feedbackUrl(assignmentId, athleteId)}/comments`;

/** Every table a feedback write may touch, to prove a refusal changed nothing. */
async function state() {
  const [feedbacks, results, comments, reads, audit] = await Promise.all([
    db().select().from(trainingFeedbacks).orderBy(asc(trainingFeedbacks.id)),
    db().select().from(trainingItemResults).orderBy(asc(trainingItemResults.id)),
    db().select().from(trainingFeedbackComments).orderBy(asc(trainingFeedbackComments.id)),
    db()
      .select()
      .from(feedbackCommentReads)
      .orderBy(asc(feedbackCommentReads.userId), asc(feedbackCommentReads.feedbackId)),
    db()
      .select({ n: sql<number>`count(*)::int` })
      .from(auditLogs),
  ]);
  return { feedbacks, results, comments, reads, audit };
}

async function feedbackRows(assignmentId: string, athleteId: string) {
  return db()
    .select()
    .from(trainingFeedbacks)
    .where(
      and(
        eq(trainingFeedbacks.assignmentId, assignmentId),
        eq(trainingFeedbacks.athleteId, athleteId),
      ),
    );
}

async function resultRows(feedbackId: string) {
  return db()
    .select()
    .from(trainingItemResults)
    .where(eq(trainingItemResults.feedbackId, feedbackId))
    .orderBy(asc(trainingItemResults.itemId), asc(trainingItemResults.setNumber));
}

/** An answered scenario: the member sent an answer to an assignment dated today. */
async function answered() {
  const context = await scenario(TODAY);
  const response = await call(
    'PUT',
    feedbackUrl(context.assignmentId, context.member.athleteId),
    context.member,
    { completed: true, rpe: 6 },
  );
  expect(response.statusCode).toBe(200);
  return context;
}

async function post(assignmentId: string, athleteId: string, who: Caller, body: string) {
  return call('POST', commentsUrl(assignmentId, athleteId), who, { body });
}

interface FeedbackJson {
  completed: boolean;
  rpe: number | null;
  mood: string | null;
  hasPain: boolean | null;
  painLocation: string | null;
  comment: string | null;
  locked: boolean;
  results: { itemId: string; setNumber: number; text: string | null }[];
}

interface CommentJson {
  id: string;
  author: { userId: string; name: string; role: string };
  body: string | null;
  createdAt: string;
  deletedAt: string | null;
}

const FORBIDDEN_KEYS = [
  'cpf',
  'rg',
  'email',
  'contactEmail',
  'bloodType',
  'allergies',
  'birthDate',
];

function expectNoForbiddenKeys(body: unknown) {
  const text = JSON.stringify(body);
  for (const key of FORBIDDEN_KEYS) expect(text).not.toContain(`"${key}"`);
}

// Tests

describe('authentication', () => {
  it.each([
    ['PUT', `/api/assignments/${MISSING_ID}/feedback/${MISSING_ID}`],
    ['GET', `/api/assignments/${MISSING_ID}/feedback`],
    ['GET', `/api/assignments/${MISSING_ID}/feedback/${MISSING_ID}/comments`],
    ['POST', `/api/assignments/${MISSING_ID}/feedback/${MISSING_ID}/comments`],
    ['DELETE', `/api/feedback-comments/${MISSING_ID}`],
  ])('%s %s answers 401 without a session', async (method, url) => {
    const before = await state();
    const response = await call(method, url, null, method === 'GET' ? undefined : {});
    expect(response.statusCode).toBe(401);
    expect(await state()).toEqual(before);
  });
});

describe('PUT /assignments/:id/feedback/:athleteId', () => {
  it('lets the athlete answer their own training with per-repetition results', async () => {
    const { member, assignmentId, items } = await scenario(TODAY);

    const response = await call('PUT', feedbackUrl(assignmentId, member.athleteId), member, {
      completed: true,
      rpe: 7,
      mood: 'good',
      hasPain: true,
      painLocation: 'panturrilha',
      comment: 'Cansei no fim',
      results: [
        { itemId: items.timed, setNumber: 1, text: '14"2' },
        { itemId: items.timed, setNumber: 2, text: '14,5' },
        { itemId: items.jump, setNumber: 1, text: '5,20m' },
      ],
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<FeedbackJson>();
    expect(body).toMatchObject({
      completed: true,
      rpe: 7,
      mood: 'good',
      hasPain: true,
      painLocation: 'panturrilha',
      comment: 'Cansei no fim',
      locked: false,
    });
    expect(body.results).toHaveLength(3);
    const [row] = await feedbackRows(assignmentId, member.athleteId);
    expect(row?.submittedBy).toBe(member.userId);
    const results = await resultRows(row!.id);
    const timed = results.filter((result) => result.itemId === items.timed);
    expect(
      timed.map((result) => [result.setNumber, result.resultText, Number(result.resultValue)]),
    ).toEqual([
      [1, '14"2', 14200],
      [2, '14,5', 14500],
    ]);
    const jump = results.find((result) => result.itemId === items.jump);
    expect(Number(jump?.resultValue)).toBe(5200);
  });

  it('accepts an answer to a training dated in the past and to an individual one', async () => {
    const coach = await caller(['coach']);
    const athlete = await athleteCaller();
    const training = await f.createTraining(coach);
    const assignmentId = await f.insertAssignment(
      training.id,
      { athleteId: athlete.athleteId },
      { date: '2026-10-01', createdBy: coach.userId },
    );
    const response = await call('PUT', feedbackUrl(assignmentId, athlete.athleteId), athlete, {
      completed: false,
    });
    expect(response.statusCode).toBe(200);
  });

  it('lets a linked guardian answer, and keeps the last writer in submitted_by', async () => {
    const { member, assignmentId } = await scenario(TODAY);
    const guardian = await guardianOf(member.athleteId);

    const first = await call('PUT', feedbackUrl(assignmentId, member.athleteId), guardian, {
      completed: true,
    });
    expect(first.statusCode).toBe(200);
    expect((await feedbackRows(assignmentId, member.athleteId))[0]?.submittedBy).toBe(
      guardian.userId,
    );

    const second = await call('PUT', feedbackUrl(assignmentId, member.athleteId), member, {
      completed: true,
    });
    expect(second.statusCode).toBe(200);
    expect((await feedbackRows(assignmentId, member.athleteId))[0]?.submittedBy).toBe(
      member.userId,
    );
  });

  it('replaces the answer and its results on a second PUT, keeping one row', async () => {
    const { member, assignmentId, items } = await scenario(TODAY);
    const url = feedbackUrl(assignmentId, member.athleteId);
    await call('PUT', url, member, {
      completed: true,
      rpe: 9,
      hasPain: true,
      painLocation: 'tornozelo',
      results: [
        { itemId: items.timed, setNumber: 1, text: '15' },
        { itemId: items.timed, setNumber: 3, text: '15"5' },
      ],
    });

    const response = await call('PUT', url, member, {
      completed: false,
      results: [{ itemId: items.timed, setNumber: 2, text: '16' }],
    });

    expect(response.statusCode).toBe(200);
    const rows = await feedbackRows(assignmentId, member.athleteId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      completed: false,
      rpe: null,
      hasPain: null,
      painLocation: null,
    });
    const results = await resultRows(rows[0]!.id);
    expect(results.map((result) => [result.setNumber, result.resultText])).toEqual([[2, '16']]);
  });

  it('answers 404 for an athlete the assignment does not reach, with nothing written', async () => {
    const { assignmentId, groupId } = await scenario(TODAY);
    const outsider = await athleteCaller();
    const excluded = await athleteCaller();
    await addMember(groupId, excluded.athleteId);
    await db()
      .insert(trainingAssignmentExclusions)
      .values({ assignmentId, athleteId: excluded.athleteId });
    const lateJoiner = await athleteCaller();
    await addMember(groupId, lateJoiner.athleteId, TOMORROW);

    const before = await state();
    for (const who of [outsider, excluded, lateJoiner]) {
      const response = await call('PUT', feedbackUrl(assignmentId, who.athleteId), who, {
        completed: true,
      });
      expect(response.statusCode).toBe(404);
    }
    expect(await state()).toEqual(before);
  });

  it('answers 403 to the coach and to management, who never write the answer', async () => {
    const { member, coach, assignmentId } = await scenario(TODAY);
    const before = await state();
    for (const who of [coach, await caller(['management']), await caller(['admin'])]) {
      const response = await call('PUT', feedbackUrl(assignmentId, member.athleteId), who, {
        completed: true,
      });
      expect(response.statusCode).toBe(403);
    }
    expect(await state()).toEqual(before);
  });

  it('answers 404 to another athlete, a guardian of another, a coach elsewhere, and unknowns', async () => {
    const { member, assignmentId } = await scenario(TODAY);
    const before = await state();
    for (const who of [
      await athleteCaller(),
      await guardianOf(await createAthlete()),
      await caller(['coach']),
    ]) {
      const response = await call('PUT', feedbackUrl(assignmentId, member.athleteId), who, {
        completed: true,
      });
      expect(response.statusCode).toBe(404);
    }
    expect(
      (await call('PUT', feedbackUrl(MISSING_ID, member.athleteId), member, { completed: true }))
        .statusCode,
    ).toBe(404);
    expect(
      (await call('PUT', feedbackUrl(assignmentId, MISSING_ID), member, { completed: true }))
        .statusCode,
    ).toBe(404);
    expect(await state()).toEqual(before);
  });

  it('answers 409 feedback_not_open before the assignment date', async () => {
    const { member, assignmentId } = await scenario(TOMORROW);
    const before = await state();
    const response = await call('PUT', feedbackUrl(assignmentId, member.athleteId), member, {
      completed: true,
    });
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('feedback_not_open');
    expect(await state()).toEqual(before);
  });

  it('answers 400 invalid_mark naming the item and the repetition', async () => {
    const { member, assignmentId, items } = await scenario(TODAY);
    const before = await state();
    const response = await call('PUT', feedbackUrl(assignmentId, member.athleteId), member, {
      completed: true,
      results: [
        { itemId: items.timed, setNumber: 1, text: '14' },
        { itemId: items.timed, setNumber: 2, text: 'rápido' },
      ],
    });
    expect(response.statusCode).toBe(400);
    const error = errorOf(response);
    expect(error.code).toBe('invalid_mark');
    expect(error.message).toContain('Tiros de 100 m');
    expect(error.message).toContain('repetição 2');
    expect(await state()).toEqual(before);
  });

  it.each([
    ['an item that records nothing', 'plain', 1],
    ['a repetition past the item sets', 'timed', 5],
    ['a second repetition of an item with no sets', 'jump', 2],
    ['an item of another training', 'foreign', 1],
  ] as const)('answers 400 invalid_result for %s', async (_name, which, setNumber) => {
    const { member, assignmentId, items, coach } = await scenario(TODAY);
    const foreign = (await f.createTraining(coach)).items.timed;
    const itemId = which === 'foreign' ? foreign : items[which];
    const before = await state();
    const response = await call('PUT', feedbackUrl(assignmentId, member.athleteId), member, {
      completed: true,
      results: [{ itemId, setNumber, text: '12' }],
    });
    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('invalid_result');
    expect(await state()).toEqual(before);
  });

  it.each([
    ['no completed', {}],
    ['rpe 11', { completed: true, rpe: 11 }],
    ['a pain location without pain', { completed: true, painLocation: 'joelho' }],
    [
      'set number zero',
      { completed: true, results: [{ itemId: MISSING_ID, setNumber: 0, text: '1' }] },
    ],
  ])('answers 400 for %s', async (_name, body) => {
    const { member, assignmentId } = await scenario(TODAY);
    const before = await state();
    const response = await call('PUT', feedbackUrl(assignmentId, member.athleteId), member, body);
    expect(response.statusCode).toBe(400);
    expect(await state()).toEqual(before);
  });

  describe('the lock after the first staff comment (M5-D23)', () => {
    it.each(['coach', 'management'] as const)(
      'answers 409 feedback_locked after a %s comment, with nothing changed',
      async (who) => {
        const { member, coach, assignmentId } = await answered();
        const author = who === 'coach' ? coach : await caller(['management']);
        expect((await post(assignmentId, member.athleteId, author, 'Boa!')).statusCode).toBe(201);

        const before = await state();
        const response = await call('PUT', feedbackUrl(assignmentId, member.athleteId), member, {
          completed: false,
        });
        expect(response.statusCode).toBe(409);
        expect(errorOf(response).code).toBe('feedback_locked');
        expect(await state()).toEqual(before);
      },
    );

    it('keeps the answer open after the athlete and a guardian comment', async () => {
      const { member, assignmentId } = await answered();
      const guardian = await guardianOf(member.athleteId);
      expect((await post(assignmentId, member.athleteId, member, 'Doeu')).statusCode).toBe(201);
      expect((await post(assignmentId, member.athleteId, guardian, 'Ok')).statusCode).toBe(201);
      const response = await call('PUT', feedbackUrl(assignmentId, member.athleteId), member, {
        completed: false,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json<FeedbackJson>().locked).toBe(false);
    });

    it('stays locked after the coach deletes their comment', async () => {
      const { member, coach, assignmentId } = await answered();
      const comment = await post(assignmentId, member.athleteId, coach, 'Boa!');
      const id = comment.json<CommentJson>().id;
      expect((await call('DELETE', `/api/feedback-comments/${id}`, coach)).statusCode).toBe(204);
      const response = await call('PUT', feedbackUrl(assignmentId, member.athleteId), member, {
        completed: false,
      });
      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('feedback_locked');
    });
  });
});

describe('GET /assignments/:id/feedback', () => {
  it('lists every answer with results to the group coach and to management', async () => {
    const { member, coach, assignmentId, items, groupId } = await scenario(TODAY);
    const second = await athleteCaller();
    await addMember(groupId, second.athleteId);
    await call('PUT', feedbackUrl(assignmentId, member.athleteId), member, {
      completed: true,
      hasPain: true,
      painLocation: 'coxa',
      results: [{ itemId: items.timed, setNumber: 1, text: '13"9' }],
    });
    await call('PUT', feedbackUrl(assignmentId, second.athleteId), second, { completed: false });

    for (const who of [coach, await caller(['management'])]) {
      const response = await call('GET', `/api/assignments/${assignmentId}/feedback`, who);
      expect(response.statusCode).toBe(200);
      const body =
        response.json<
          { athleteId: string; fullName: string; feedback: FeedbackJson; unreadComments: number }[]
        >();
      expect(body).toHaveLength(2);
      const mine = body.find((row) => row.athleteId === member.athleteId);
      expect(mine?.feedback).toMatchObject({
        painLocation: 'coxa',
        results: [{ itemId: items.timed, setNumber: 1, text: '13"9' }],
      });
      expect(mine?.unreadComments).toBe(0);
      expectNoForbiddenKeys(body);
    }
  });

  it('answers 404 to the athlete, a guardian, and a coach of another group', async () => {
    const { member, assignmentId } = await answered();
    for (const who of [member, await guardianOf(member.athleteId), await caller(['coach'])]) {
      const response = await call('GET', `/api/assignments/${assignmentId}/feedback`, who);
      expect(response.statusCode).toBe(404);
    }
  });
});

describe('comment threads', () => {
  it('answers 404 before the answer exists', async () => {
    const { member, coach, assignmentId } = await scenario(TODAY);
    const before = await state();
    expect((await post(assignmentId, member.athleteId, member, 'Oi')).statusCode).toBe(404);
    expect((await post(assignmentId, member.athleteId, coach, 'Oi')).statusCode).toBe(404);
    expect((await call('GET', commentsUrl(assignmentId, member.athleteId), coach)).statusCode).toBe(
      404,
    );
    expect(await state()).toEqual(before);
  });

  it('lets the athlete, a guardian, the coach and management post, oldest first with names and roles', async () => {
    const { member, coach, assignmentId } = await answered();
    const guardian = await guardianOf(member.athleteId);
    const management = await caller(['management']);

    const first = await post(assignmentId, member.athleteId, member, '  Senti cansaço  ');
    expect(first.statusCode).toBe(201);
    expect(first.json<CommentJson>()).toMatchObject({
      body: 'Senti cansaço',
      author: { userId: member.userId, role: 'athlete' },
      deletedAt: null,
    });
    await post(assignmentId, member.athleteId, guardian, 'Ela dormiu pouco');
    await post(assignmentId, member.athleteId, coach, 'Vamos ajustar');
    await post(assignmentId, member.athleteId, management, 'Acompanhando');

    const response = await call('GET', commentsUrl(assignmentId, member.athleteId), member);
    expect(response.statusCode).toBe(200);
    const body = response.json<CommentJson[]>();
    expect(body.map((comment) => [comment.body, comment.author.role])).toEqual([
      ['Senti cansaço', 'athlete'],
      ['Ela dormiu pouco', 'guardian'],
      ['Vamos ajustar', 'coach'],
      ['Acompanhando', 'management'],
    ]);
    expect(body[0]?.author.name).toMatch(/^Pessoa feedback/);
    expectNoForbiddenKeys(body);
  });

  it.each([
    ['blank', '   '],
    ['2001 characters', 'a'.repeat(2001)],
  ])('answers 400 for a %s body', async (_name, text) => {
    const { member, assignmentId } = await answered();
    const before = await state();
    expect((await post(assignmentId, member.athleteId, member, text)).statusCode).toBe(400);
    expect(await state()).toEqual(before);
  });

  it('accepts a 2000-character body', async () => {
    const { member, assignmentId } = await answered();
    expect((await post(assignmentId, member.athleteId, member, 'a'.repeat(2000))).statusCode).toBe(
      201,
    );
  });

  it('answers 404 to outsiders reading or posting, with nothing changed', async () => {
    const { member, assignmentId } = await answered();
    await post(assignmentId, member.athleteId, member, 'Oi');
    const before = await state();
    for (const who of [
      await athleteCaller(),
      await guardianOf(await createAthlete()),
      await caller(['coach']),
    ]) {
      expect((await call('GET', commentsUrl(assignmentId, member.athleteId), who)).statusCode).toBe(
        404,
      );
      expect((await post(assignmentId, member.athleteId, who, 'Intruso')).statusCode).toBe(404);
    }
    expect(await state()).toEqual(before);
  });

  it('records how far the reader has read', async () => {
    const { member, coach, assignmentId } = await answered();
    await post(assignmentId, member.athleteId, member, 'Oi');
    expect((await call('GET', commentsUrl(assignmentId, member.athleteId), coach)).statusCode).toBe(
      200,
    );
    const [feedback] = await feedbackRows(assignmentId, member.athleteId);
    const reads = await db()
      .select()
      .from(feedbackCommentReads)
      .where(eq(feedbackCommentReads.feedbackId, feedback!.id));
    expect(reads.map((row) => row.userId)).toEqual([coach.userId]);
  });
});

describe('DELETE /feedback-comments/:id', () => {
  it('lets the author delete their own: soft deleted, shown without body, audited by ids', async () => {
    const { member, coach, assignmentId } = await answered();
    const created = await post(assignmentId, member.athleteId, member, SECRET_COMMENT);
    const id = created.json<CommentJson>().id;

    const response = await call('DELETE', `/api/feedback-comments/${id}`, member);

    expect(response.statusCode).toBe(204);
    const [row] = await db()
      .select()
      .from(trainingFeedbackComments)
      .where(eq(trainingFeedbackComments.id, id));
    expect(row).toMatchObject({ body: SECRET_COMMENT, deletedBy: member.userId });
    expect(row?.deletedAt).not.toBeNull();
    const thread = await call('GET', commentsUrl(assignmentId, member.athleteId), coach);
    const [shown] = thread.json<CommentJson[]>();
    expect(shown).toMatchObject({ id, body: null });
    expect(shown?.deletedAt).not.toBeNull();
    expect(thread.body).not.toContain(SECRET_COMMENT);

    const audit = await db()
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'feedback_comment.delete'), eq(auditLogs.entityId, id)));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ entity: 'feedback_comment', actorUserId: member.userId });
    expect(JSON.stringify(audit[0]?.changes)).not.toContain(SECRET_COMMENT);
  });

  it('lets management delete any comment', async () => {
    const { member, coach, assignmentId } = await answered();
    const id = (await post(assignmentId, member.athleteId, coach, 'Boa')).json<CommentJson>().id;
    const response = await call(
      'DELETE',
      `/api/feedback-comments/${id}`,
      await caller(['management']),
    );
    expect(response.statusCode).toBe(204);
  });

  it("answers 403 to a participant deleting someone else's comment, with nothing changed", async () => {
    const { member, coach, assignmentId } = await answered();
    const athletes = (await post(assignmentId, member.athleteId, member, 'Oi')).json<CommentJson>();
    const coachs = (await post(assignmentId, member.athleteId, coach, 'Boa')).json<CommentJson>();
    const before = await state();
    expect((await call('DELETE', `/api/feedback-comments/${athletes.id}`, coach)).statusCode).toBe(
      403,
    );
    expect((await call('DELETE', `/api/feedback-comments/${coachs.id}`, member)).statusCode).toBe(
      403,
    );
    expect(await state()).toEqual(before);
  });

  it('answers 404 to an outsider and for an unknown comment', async () => {
    const { member, assignmentId } = await answered();
    const id = (await post(assignmentId, member.athleteId, member, 'Oi')).json<CommentJson>().id;
    const before = await state();
    expect(
      (await call('DELETE', `/api/feedback-comments/${id}`, await caller(['coach']))).statusCode,
    ).toBe(404);
    expect((await call('DELETE', `/api/feedback-comments/${MISSING_ID}`, member)).statusCode).toBe(
      404,
    );
    expect(await state()).toEqual(before);
  });
});

describe('unread comment counts in the weeks (M5-D22)', () => {
  interface AthleteWeekRow {
    id: string;
    seen: boolean;
    unreadComments: number;
    feedback: FeedbackJson | null;
  }

  async function athleteWeekRow(who: Caller, athleteId: string, assignmentId: string) {
    const response = await call('GET', `/api/athletes/${athleteId}/week?week=${WEEK}`, who);
    expect(response.statusCode).toBe(200);
    return response
      .json<{ assignments: AthleteWeekRow[] }>()
      .assignments.find((row) => row.id === assignmentId);
  }

  async function coachWeekRow(who: Caller, assignmentId: string) {
    const response = await call('GET', `/api/assignments/week?week=${WEEK}`, who);
    expect(response.statusCode).toBe(200);
    return response
      .json<{ assignments: { id: string; unreadComments: number }[] }>()
      .assignments.find((row) => row.id === assignmentId);
  }

  it("counts the coach's comments for the athlete until the athlete reads the thread", async () => {
    const { member, coach, assignmentId } = await answered();
    await post(assignmentId, member.athleteId, member, 'Minha dúvida');
    await post(assignmentId, member.athleteId, coach, 'Resposta 1');
    const deleted = await post(assignmentId, member.athleteId, coach, 'Resposta 2');
    await call('DELETE', `/api/feedback-comments/${deleted.json<CommentJson>().id}`, coach);
    await post(assignmentId, member.athleteId, coach, 'Resposta 3');

    expect(await athleteWeekRow(member, member.athleteId, assignmentId)).toMatchObject({
      seen: false,
      unreadComments: 2,
      feedback: { locked: true },
    });
    await call('GET', commentsUrl(assignmentId, member.athleteId), member);
    expect((await athleteWeekRow(member, member.athleteId, assignmentId))?.unreadComments).toBe(0);
  });

  it("counts the athletes' comments for the coach across answers until the coach reads", async () => {
    const { member, coach, assignmentId, groupId } = await answered();
    const second = await athleteCaller();
    await addMember(groupId, second.athleteId);
    await call('PUT', feedbackUrl(assignmentId, second.athleteId), second, { completed: true });
    await post(assignmentId, member.athleteId, member, 'Oi');
    await post(assignmentId, second.athleteId, second, 'Oi');
    await post(assignmentId, second.athleteId, second, 'Oi de novo');
    await post(assignmentId, member.athleteId, coach, 'Minha resposta');

    expect((await coachWeekRow(coach, assignmentId))?.unreadComments).toBe(3);
    await call('GET', commentsUrl(assignmentId, second.athleteId), coach);
    expect((await coachWeekRow(coach, assignmentId))?.unreadComments).toBe(1);
    await post(assignmentId, second.athleteId, second, 'Mais uma');
    expect((await coachWeekRow(coach, assignmentId))?.unreadComments).toBe(2);
  });

  it('shows zero unread and no answer to a coach who does not manage the assignment', async () => {
    const { member, assignmentId, coach } = await answered();
    const otherCoach = await caller(['coach']);
    const training = await f.createTraining(otherCoach);
    const individual = await f.insertAssignment(
      training.id,
      { athleteId: member.athleteId },
      { date: TODAY, createdBy: otherCoach.userId },
    );
    await call('PUT', feedbackUrl(individual, member.athleteId), member, { completed: true });
    await post(individual, member.athleteId, member, 'Para o outro treinador');
    const row = await athleteWeekRow(coach, member.athleteId, individual);
    expect(row).toMatchObject({ unreadComments: 0, feedback: null });
    expect((await athleteWeekRow(coach, member.athleteId, assignmentId))?.unreadComments).toBe(0);
  });
});

describe('health-adjacent text never reaches logs, audit values or errors (M5-D14)', () => {
  it('keeps the pain location and comments out of the log and the audit table', async () => {
    const { member, coach, assignmentId, items } = await scenario(TODAY);
    const url = feedbackUrl(assignmentId, member.athleteId);
    logLines.length = 0;
    const answer = {
      completed: true,
      hasPain: true,
      painLocation: PAIN,
      comment: SECRET_COMMENT,
    };

    const ok = await call('PUT', url, member, answer);
    expect(ok.statusCode).toBe(200);
    const invalid = await call('PUT', url, member, {
      ...answer,
      results: [{ itemId: items.timed, setNumber: 1, text: 'x' }],
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.body).not.toContain(PAIN);
    const tooLong = await call('PUT', url, member, {
      ...answer,
      comment: `${PAIN}${'a'.repeat(2001)}`,
    });
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.body).not.toContain(PAIN);
    const comment = await post(assignmentId, member.athleteId, coach, `${SECRET_COMMENT}-coach`);
    await call('DELETE', `/api/feedback-comments/${comment.json<CommentJson>().id}`, coach);
    const locked = await call('PUT', url, member, answer);
    expect(locked.statusCode).toBe(409);
    expect(locked.body).not.toContain(PAIN);

    const log = logLines.join('');
    expect(log).toContain(assignmentId);
    expect(log).not.toContain(PAIN);
    expect(log).not.toContain(SECRET_COMMENT);
    const audit = JSON.stringify(await db().select().from(auditLogs));
    expect(audit).not.toContain(PAIN);
    expect(audit).not.toContain(SECRET_COMMENT);
  });
});

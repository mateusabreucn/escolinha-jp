import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { errorOf, feedbackFixtures } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  auditLogs,
  trainingAssignments,
  trainingFeedbackComments,
  trainingBlocks,
  trainingFeedbacks,
  trainingItemResults,
} from '../../db/schema/index.js';

// Concurrency of the feedback write with the writes that check for feedback (M5-D6, D8), and of
// two first answers to the same assignment.
// Each test runs two requests in two transactions and forces the interleaving: a test-only
// trigger makes one transaction wait, at a chosen statement, on an advisory lock the test holds.
// While it waits, the other request starts; the row locks must make it wait as well, so exactly
// one order of the two is possible and the content never changes under an existing answer.

const NOW = new Date('2026-12-01T15:00:00Z');
const TODAY = '2026-12-01';
const GATE = 4242;

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
/** One connection, so the session-level advisory lock and its release use the same backend. */
let gate: postgres.Sql;
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'locks');
const { call, scenario } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  gate = postgres(database.url, { max: 1, onnotice: () => undefined });
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
  await gate.unsafe(`
    create function test_gate() returns trigger language plpgsql as $$
    begin
      perform pg_advisory_xact_lock_shared(${GATE});
      return null;
    end $$;
  `);
});

afterEach(async () => {
  await gate.unsafe(`
    drop trigger if exists test_gate on training_feedbacks;
    drop trigger if exists test_gate on training_blocks;
    drop trigger if exists test_gate on training_feedback_comments;
    select pg_advisory_unlock_all();
  `);
});

afterAll(async () => {
  await app.close();
  await gate.end({ timeout: 2 });
  await connection.close();
  await database.stop();
});

/** Makes every `event` on `table` wait until the gate opens, inside the writer's transaction. */
async function closeGate(
  table: string,
  event: 'insert or update' | 'delete' | 'insert' | 'update',
) {
  await gate.unsafe(
    `create trigger test_gate before ${event} on ${table}
     for each statement execute function test_gate()`,
  );
  await gate`select pg_advisory_lock(${GATE})`;
}

async function openGate() {
  await gate`select pg_advisory_unlock(${GATE})`;
}

/** Waits until `count` backends of this database wait on a lock (the gate or a row lock). */
async function waitForWaiters(count: number) {
  await vi.waitFor(
    async () => {
      const [row] = await gate<{ n: number }[]>`
        select count(*)::int as n from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock'
      `;
      expect(row?.n).toBe(count);
    },
    { timeout: 5000, interval: 20 },
  );
}

/** A request that records when it settles, to prove it waited. */
function track<T>(promise: Promise<T>, order: string[], name: string) {
  return promise.then((value) => {
    order.push(name);
    return value;
  });
}

async function blockIds(trainingId: string) {
  const rows = await db()
    .select({ id: trainingBlocks.id })
    .from(trainingBlocks)
    .where(eq(trainingBlocks.trainingId, trainingId));
  return rows.map((row) => row.id).sort();
}

const NEW_CONTENT = {
  mode: 'prescribed',
  blocks: [{ kind: 'warmup', position: 1, items: [{ position: 1, exercise: 'Trote' }] }],
};

describe('an answer and a content replace (PUT /trainings/:id/content)', () => {
  it('makes the replace wait for an answer in progress, then refuse it: the content stays', async () => {
    const { member, coach, assignmentId, training } = await scenario(TODAY);
    const blocksBefore = await blockIds(training.id);
    const order: string[] = [];
    await closeGate('training_feedbacks', 'insert or update');

    // An answer with no results: no foreign key on the items protects it, only the row locks.
    const answer = track(
      call('PUT', `/api/assignments/${assignmentId}/feedback/${member.athleteId}`, member, {
        completed: true,
      }),
      order,
      'answer',
    );
    await waitForWaiters(1);
    const replace = track(
      call('PUT', `/api/trainings/${training.id}/content`, coach, NEW_CONTENT),
      order,
      'replace',
    );
    await waitForWaiters(2);
    expect(order).toEqual([]);
    await openGate();

    const [answered, replaced] = await Promise.all([answer, replace]);
    expect(answered.statusCode).toBe(200);
    expect(replaced.statusCode).toBe(409);
    expect(errorOf(replaced).code).toBe('training_has_feedback');
    expect(await blockIds(training.id)).toEqual(blocksBefore);
  });

  it('makes an answer wait for a replace in progress, then check it against the new content', async () => {
    const { member, coach, assignmentId, training } = await scenario(TODAY);
    const order: string[] = [];
    await closeGate('training_blocks', 'delete');

    const replace = track(
      call('PUT', `/api/trainings/${training.id}/content`, coach, NEW_CONTENT),
      order,
      'replace',
    );
    await waitForWaiters(1);
    const answer = track(
      call('PUT', `/api/assignments/${assignmentId}/feedback/${member.athleteId}`, member, {
        completed: true,
        // The old timed item: after the replace it no longer belongs to the training.
        results: [{ itemId: training.items.timed, setNumber: 1, text: '14' }],
      }),
      order,
      'answer',
    );
    await waitForWaiters(2);
    expect(order).toEqual([]);
    await openGate();

    const [replaced, answered] = await Promise.all([replace, answer]);
    expect(replaced.statusCode).toBe(200);
    expect(answered.statusCode).toBe(400);
    expect(errorOf(answered).code).toBe('invalid_result');
    const feedbacks = await db()
      .select()
      .from(trainingFeedbacks)
      .where(eq(trainingFeedbacks.assignmentId, assignmentId));
    expect(feedbacks).toEqual([]);
  });
});

describe('an answer and an assignment edit (PATCH /assignments/:id)', () => {
  it('makes the edit wait for an answer in progress, then refuse it: the date stays', async () => {
    const { member, coach, assignmentId } = await scenario(TODAY);
    const order: string[] = [];
    await closeGate('training_feedbacks', 'insert or update');

    const answer = track(
      call('PUT', `/api/assignments/${assignmentId}/feedback/${member.athleteId}`, member, {
        completed: true,
      }),
      order,
      'answer',
    );
    await waitForWaiters(1);
    const edit = track(
      call('PATCH', `/api/assignments/${assignmentId}`, coach, { date: '2026-12-05' }),
      order,
      'edit',
    );
    await waitForWaiters(2);
    expect(order).toEqual([]);
    await openGate();

    const [answered, edited] = await Promise.all([answer, edit]);
    expect(answered.statusCode).toBe(200);
    expect(edited.statusCode).toBe(409);
    expect(errorOf(edited).code).toBe('assignment_has_feedback');
    const [row] = await db()
      .select({ date: trainingAssignments.date })
      .from(trainingAssignments)
      .where(eq(trainingAssignments.id, assignmentId));
    expect(row?.date).toBe(TODAY);
  });
});

describe('two first answers at once (the athlete and a guardian)', () => {
  it('keeps one answer: the later writer replaces the earlier one, results included', async () => {
    const { member, assignmentId, items } = await scenario(TODAY);
    const guardian = await f.guardianOf(member.athleteId);
    const url = `/api/assignments/${assignmentId}/feedback/${member.athleteId}`;
    const order: string[] = [];
    await closeGate('training_feedbacks', 'insert or update');

    const fromAthlete = track(
      call('PUT', url, member, {
        completed: true,
        results: [{ itemId: items.timed, setNumber: 1, text: '14' }],
      }),
      order,
      'athlete',
    );
    const fromGuardian = track(
      call('PUT', url, guardian, {
        completed: false,
        results: [
          { itemId: items.timed, setNumber: 1, text: '15' },
          { itemId: items.timed, setNumber: 2, text: '16' },
        ],
      }),
      order,
      'guardian',
    );
    await waitForWaiters(2);
    expect(order).toEqual([]);
    await openGate();

    const responses = await Promise.all([fromAthlete, fromGuardian]);
    expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);
    const rows = await db()
      .select()
      .from(trainingFeedbacks)
      .where(eq(trainingFeedbacks.assignmentId, assignmentId));
    expect(rows).toHaveLength(1);
    const results = await db()
      .select({ text: trainingItemResults.resultText })
      .from(trainingItemResults)
      .where(eq(trainingItemResults.feedbackId, rows[0]!.id))
      .orderBy(asc(trainingItemResults.setNumber));
    const texts = results.map((result) => result.text);
    if (rows[0]?.submittedBy === member.userId) {
      expect([rows[0].completed, texts]).toEqual([true, ['14']]);
    } else {
      expect(rows[0]?.submittedBy).toBe(guardian.userId);
      expect([rows[0]?.completed, texts]).toEqual([false, ['15', '16']]);
    }
  });
});

describe('comment writes on one thread run one after the other (DEV-172)', () => {
  /** The member answered; `comments` is the thread URL; the member posted one comment. */
  async function threadWithComment() {
    const context = await scenario(TODAY);
    const { member, assignmentId } = context;
    const answer = await call(
      'PUT',
      `/api/assignments/${assignmentId}/feedback/${member.athleteId}`,
      member,
      { completed: true },
    );
    expect(answer.statusCode).toBe(200);
    const comments = `/api/assignments/${assignmentId}/feedback/${member.athleteId}/comments`;
    const posted = await call('POST', comments, member, { body: 'Pergunta' });
    expect(posted.statusCode).toBe(201);
    return { ...context, comments, commentId: posted.json<{ id: string }>().id };
  }

  async function commentRow(id: string) {
    const [row] = await db()
      .select()
      .from(trainingFeedbackComments)
      .where(eq(trainingFeedbackComments.id, id));
    return row;
  }

  async function auditChanges(id: string) {
    const rows = await db()
      .select({ action: auditLogs.action, changes: auditLogs.changes })
      .from(auditLogs)
      .where(and(eq(auditLogs.entity, 'feedback_comment'), eq(auditLogs.entityId, id)))
      .orderBy(asc(auditLogs.id));
    return rows;
  }

  it("makes the athlete's edit wait for a coach reply in progress, then refuse it (409)", async () => {
    const { member, coach, comments, commentId } = await threadWithComment();
    const order: string[] = [];
    await closeGate('training_feedback_comments', 'insert');

    const reply = track(call('POST', comments, coach, { body: 'Resposta' }), order, 'reply');
    await waitForWaiters(1);
    const edit = track(
      call('PATCH', `${comments}/${commentId}`, member, { body: 'Outra pergunta' }),
      order,
      'edit',
    );
    await waitForWaiters(2);
    expect(order).toEqual([]);
    await openGate();

    const [replied, edited] = await Promise.all([reply, edit]);
    expect(replied.statusCode).toBe(201);
    expect(edited.statusCode).toBe(409);
    expect(errorOf(edited).code).toBe('comment_locked');
    expect((await commentRow(commentId))?.body).toBe('Pergunta');
    expect(await auditChanges(commentId)).toEqual([]);
  });

  it('makes a coach reply wait for an edit in progress: the edit lands before the reply', async () => {
    const { member, coach, comments, commentId } = await threadWithComment();
    const order: string[] = [];
    await closeGate('training_feedback_comments', 'update');

    const edit = track(
      call('PATCH', `${comments}/${commentId}`, member, { body: 'Pergunta corrigida' }),
      order,
      'edit',
    );
    await waitForWaiters(1);
    const reply = track(call('POST', comments, coach, { body: 'Resposta' }), order, 'reply');
    await waitForWaiters(2);
    expect(order).toEqual([]);
    await openGate();

    const [edited, replied] = await Promise.all([edit, reply]);
    expect(edited.statusCode).toBe(200);
    expect(replied.statusCode).toBe(201);
    expect((await commentRow(commentId))?.body).toBe('Pergunta corrigida');
  });

  it('makes a delete wait for an edit in progress, then delete the edited text', async () => {
    const { member, comments, commentId } = await threadWithComment();
    const order: string[] = [];
    await closeGate('training_feedback_comments', 'update');

    const edit = track(
      call('PATCH', `${comments}/${commentId}`, member, { body: 'Corrigida' }),
      order,
      'edit',
    );
    await waitForWaiters(1);
    const remove = track(call('DELETE', `${comments}/${commentId}`, member), order, 'delete');
    await waitForWaiters(2);
    expect(order).toEqual([]);
    await openGate();

    const [edited, removed] = await Promise.all([edit, remove]);
    expect([edited.statusCode, removed.statusCode]).toEqual([200, 204]);
    expect((await commentRow(commentId))?.deletedAt).not.toBeNull();
    expect(await auditChanges(commentId)).toEqual([
      {
        action: 'feedback_comment.update',
        changes: { body: { before: 'Pergunta', after: 'Corrigida' } },
      },
      {
        action: 'feedback_comment.delete',
        changes: { body: { before: 'Corrigida', after: null } },
      },
    ]);
  });

  it('makes an edit wait for a delete in progress, then refuse it (409 comment_deleted)', async () => {
    const { member, comments, commentId } = await threadWithComment();
    const order: string[] = [];
    await closeGate('training_feedback_comments', 'update');

    const remove = track(call('DELETE', `${comments}/${commentId}`, member), order, 'delete');
    await waitForWaiters(1);
    const edit = track(
      call('PATCH', `${comments}/${commentId}`, member, { body: 'Tarde demais' }),
      order,
      'edit',
    );
    await waitForWaiters(2);
    expect(order).toEqual([]);
    await openGate();

    const [removed, edited] = await Promise.all([remove, edit]);
    expect(removed.statusCode).toBe(204);
    expect(edited.statusCode).toBe(409);
    expect(errorOf(edited).code).toBe('comment_deleted');
    expect(await auditChanges(commentId)).toHaveLength(1);
  });

  it('applies two edits one after the other: the audit chain has no gap', async () => {
    const { member, comments, commentId } = await threadWithComment();
    const order: string[] = [];
    await closeGate('training_feedback_comments', 'update');

    const first = track(
      call('PATCH', `${comments}/${commentId}`, member, { body: 'Primeira' }),
      order,
      'first',
    );
    await waitForWaiters(1);
    const second = track(
      call('PATCH', `${comments}/${commentId}`, member, { body: 'Segunda' }),
      order,
      'second',
    );
    await waitForWaiters(2);
    expect(order).toEqual([]);
    await openGate();

    const responses = await Promise.all([first, second]);
    expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);
    expect((await commentRow(commentId))?.body).toBe('Segunda');
    expect(await auditChanges(commentId)).toEqual([
      {
        action: 'feedback_comment.update',
        changes: { body: { before: 'Pergunta', after: 'Primeira' } },
      },
      {
        action: 'feedback_comment.update',
        changes: { body: { before: 'Primeira', after: 'Segunda' } },
      },
    ]);
  });
});

it('leaves no waiting backend behind', async () => {
  const [row] = await gate<{ n: number }[]>`
    select count(*)::int as n from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'
  `;
  expect(row?.n).toBe(0);
});

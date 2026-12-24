import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  chatFixtures,
  conversationUrl,
  messagesUrl,
  messageUrl,
  readUrl,
  type ItemJson,
} from '../../../test/helpers/chat-fixtures.js';
import { errorOf, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { auditLogs, chatMessages, chatReads } from '../../db/schema/index.js';

// Sending, deleting and reading messages (DEV-351), and what the log may say about them.

const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const NOW = new Date('2026-12-01T15:00:00Z');
const SECRET = 'texto-sigiloso-da-mensagem';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const logLines: string[] = [];
const db = () => connection.db;

const f = chatFixtures(db, () => app, 'chat-messages');
const { call, caller, athleteCaller, guardianOf } = f;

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

const stored = (athleteId: string) =>
  db()
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.athleteId, athleteId))
    .orderBy(asc(chatMessages.createdAt));

describe('chat: send', () => {
  it('stores the trimmed text and answers the item, deletable by its author', async () => {
    const { coach, member } = await f.scenario('2026-12-01');
    const clientId = randomUUID();
    const response = await f.send(member.athleteId, coach, '  Treino às 18h \n', clientId);
    expect(response.statusCode).toBe(201);
    const [row] = await stored(member.athleteId);
    expect(response.json()).toEqual({
      type: 'message',
      id: row!.id,
      at: row!.createdAt.toISOString(),
      author: { userId: coach.userId, name: expect.any(String) as string },
      body: 'Treino às 18h',
      deletedAt: null,
      clientId,
      canDelete: true,
    });
    expect(row).toMatchObject({ body: 'Treino às 18h', authorUserId: coach.userId, clientId });
    // Only the author gets the client id back.
    const seen = (await f.timeline(member.athleteId, member)).items.at(-1);
    expect(seen).toMatchObject({ id: row!.id, clientId: null, canDelete: false });
  });

  it('stores one message when the same send arrives twice, even at once', async () => {
    const member = await athleteCaller();
    const clientId = randomUUID();
    const answers = await Promise.all(
      [1, 2, 3, 4].map(() => f.send(member.athleteId, member, 'Uma vez só', clientId)),
    );
    const retry = await f.send(member.athleteId, member, 'Uma vez só', clientId);
    expect([...answers, retry].map((answer) => answer.statusCode)).toEqual([
      201, 201, 201, 201, 201,
    ]);
    const sentIds = new Set([...answers, retry].map((answer) => answer.json<ItemJson>().id));
    expect(sentIds.size).toBe(1);
    expect(await stored(member.athleteId)).toHaveLength(1);
  });

  it('keeps the same client id of two people, or of two conversations, apart', async () => {
    const { coach, member } = await f.scenario('2026-12-01');
    const other = await f.createAthlete();
    const admin = await caller(['admin']);
    const clientId = randomUUID();
    for (const [athleteId, who] of [
      [member.athleteId, coach],
      [member.athleteId, member],
      [member.athleteId, admin],
      [other, admin],
    ] as const) {
      expect((await f.send(athleteId, who, `de ${who.userId}`, clientId)).statusCode).toBe(201);
    }
    expect(await stored(member.athleteId)).toHaveLength(3);
    expect(await stored(other)).toHaveLength(1);
  });

  it('does not bring a deleted message back on a retry', async () => {
    const member = await athleteCaller();
    const clientId = randomUUID();
    const first = (await f.send(member.athleteId, member, 'Ops', clientId)).json<ItemJson>();
    await call('DELETE', messageUrl(member.athleteId, first.id), member);
    const retry = await f.send(member.athleteId, member, 'Ops', clientId);
    expect(retry.json()).toMatchObject({ id: first.id, body: null });
    expect((await stored(member.athleteId)).map((row) => row.body)).toEqual(['']);
  });

  it('gives each message of a conversation a later instant than the one before', async () => {
    const member = await athleteCaller();
    // The last one is ahead of the database clock, as after a clock correction.
    await f.insertMessage(member.athleteId, member, '2099-01-01T00:00:00Z', { body: 'relógio' });
    await Promise.all([1, 2, 3].map((n) => f.sent(member.athleteId, member, `m${n}`)));
    const rows = await db().execute<{ n: number; distinct_at: number; first: string }>(
      `select count(*)::int as n, count(distinct created_at)::int as distinct_at,
              (array_agg(body order by created_at))[1] as first
       from chat_messages where athlete_id = '${member.athleteId}'`,
    );
    expect(rows[0]).toEqual({ n: 4, distinct_at: 4, first: 'relógio' });
  });

  it('answers 400 to an empty, blank, long or malformed message and stores nothing', async () => {
    const member = await athleteCaller();
    const url = messagesUrl(member.athleteId);
    for (const payload of [
      { clientId: randomUUID(), body: '' },
      { clientId: randomUUID(), body: '  \n ' },
      { clientId: randomUUID(), body: 'a'.repeat(2001) },
      { clientId: randomUUID(), body: 'a\u0000b' },
      { clientId: 'abc', body: 'Oi' },
      { body: 'Oi' },
      { clientId: randomUUID() },
    ]) {
      const response = await call('POST', url, member, payload);
      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('validation_failed');
    }
    expect(await stored(member.athleteId)).toEqual([]);
    expect((await f.send(member.athleteId, member, 'a'.repeat(2000))).statusCode).toBe(201);
  });

  it('limits how much one person sends, not everyone behind the same address', async () => {
    const { coach, member } = await f.scenario('2026-12-01');
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) {
      statuses.push((await f.send(member.athleteId, coach, `m${i}`)).statusCode);
    }
    expect(statuses.slice(0, 30).every((status) => status === 201)).toBe(true);
    expect(statuses[30]).toBe(429);
    const refused = await f.send(member.athleteId, coach, 'mais uma');
    expect(errorOf(refused).code).toBe('rate_limited');
    expect(await stored(member.athleteId)).toHaveLength(30);
    // Same address: another person still writes, and the coach still reads.
    expect((await f.send(member.athleteId, member, 'Oi')).statusCode).toBe(201);
    expect((await call('GET', conversationUrl(member.athleteId), coach)).statusCode).toBe(200);
  });
});

describe('chat: delete', () => {
  const auditOf = (id: string) => db().select().from(auditLogs).where(eq(auditLogs.entityId, id));

  it('lets the author delete: blank body, a deleted item and one audit row', async () => {
    const { coach, member } = await f.scenario('2026-12-01');
    const { id } = await f.sent(member.athleteId, member, 'Mandei errado');
    const response = await call('DELETE', messageUrl(member.athleteId, id), member);
    expect(response.statusCode).toBe(204);

    const [row] = await stored(member.athleteId);
    expect(row).toMatchObject({ id, body: '', deletedBy: member.userId });
    expect(row!.deletedAt).not.toBeNull();
    const item = (await f.timeline(member.athleteId, coach)).items.find((it) => it.id === id);
    expect(item).toMatchObject({
      type: 'message',
      body: null,
      deletedAt: row!.deletedAt!.toISOString(),
      author: { userId: member.userId },
      canDelete: false,
    });
    expect((await f.conversation(coach, member.athleteId)).lastItem).toMatchObject({
      id,
      body: null,
    });
    const audits = await auditOf(id);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorUserId: member.userId,
      action: 'chat_message.delete',
      entity: 'chat_message',
      changes: { body: { before: 'Mandei errado', after: null } },
    });
  });

  it('lets management and admin delete any message, and nobody else', async () => {
    const { coach, member } = await f.scenario('2026-12-01');
    const guardian = await guardianOf(member.athleteId);
    for (const role of ['management', 'admin'] as const) {
      const { id } = await f.sent(member.athleteId, member, 'Oi');
      for (const who of [coach, guardian]) {
        const refused = await call('DELETE', messageUrl(member.athleteId, id), who);
        expect(refused.statusCode).toBe(403);
        expect(errorOf(refused).code).toBe('message_not_author');
      }
      expect(await auditOf(id)).toEqual([]);
      const staff = await caller([role]);
      const removed = await call('DELETE', messageUrl(member.athleteId, id), staff);
      expect(removed.statusCode).toBe(204);
      expect((await auditOf(id))[0]).toMatchObject({ actorUserId: staff.userId });
    }
  });

  it('answers 409 to a second delete, at once or later, and audits only the first', async () => {
    const member = await athleteCaller();
    const { id } = await f.sent(member.athleteId, member, 'Oi');
    const url = messageUrl(member.athleteId, id);
    const answers = await Promise.all([1, 2, 3].map(() => call('DELETE', url, member)));
    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([204, 409, 409]);
    const again = await call('DELETE', url, member);
    expect(errorOf(again).code).toBe('message_deleted');
    expect(await auditOf(id)).toHaveLength(1);
  });

  it('keeps the message when the audit row cannot be written', async () => {
    const member = await athleteCaller();
    const { id } = await f.sent(member.athleteId, member, `${SECRET}-auditoria`);
    await db().execute(
      `alter table audit_logs add constraint no_chat check (entity <> 'chat_message') not valid`,
    );
    try {
      const failed = await call('DELETE', messageUrl(member.athleteId, id), member);
      expect(failed.statusCode).toBe(500);
      expect(failed.payload).not.toContain(SECRET);
    } finally {
      await db().execute('alter table audit_logs drop constraint no_chat');
    }
    expect((await stored(member.athleteId))[0]).toMatchObject({
      body: `${SECRET}-auditoria`,
      deletedAt: null,
    });
    expect(logLines.some((line) => line.includes('request failed'))).toBe(true);
    expect(logLines.join('')).not.toContain(SECRET);
  });

  it('answers 404 to a message that does not exist and 400 to a bad id', async () => {
    const member = await athleteCaller();
    const missing = await call('DELETE', messageUrl(member.athleteId, MISSING_ID), member);
    expect(missing.statusCode).toBe(404);
    expect(errorOf(missing).code).toBe('message_not_found');
    expect((await call('DELETE', messageUrl(member.athleteId, 'x'), member)).statusCode).toBe(400);
  });
});

describe('chat: read and unread', () => {
  const weekUnread = async (who: Caller, athleteId: string) => {
    const response = await call('GET', `/api/athletes/${athleteId}/week?week=2026-W49`, who);
    expect(response.statusCode).toBe(200);
    return response
      .json<{ assignments: { unreadComments: number }[] }>()
      .assignments.reduce((sum, entry) => sum + entry.unreadComments, 0);
  };
  const staffWeekUnread = async (who: Caller) =>
    (await call('GET', '/api/assignments/news', who)).json<{ unreadComments: number }>()
      .unreadComments;

  it('counts on each side what the other wrote, never the own messages', async () => {
    const { coach, member } = await f.scenario('2026-12-01');
    const { athleteId } = member;
    await f.sent(athleteId, coach, 'um');
    const last = await f.sent(athleteId, coach, 'dois');
    await f.sent(athleteId, member, 'resposta');

    expect((await f.conversation(member, athleteId)).unreadCount).toBe(2);
    expect(await f.unread(member)).toBe(2);
    expect((await f.conversation(coach, athleteId)).unreadCount).toBe(1);
    expect(await f.unread(coach)).toBe(1);

    expect((await f.read(athleteId, member, last)).statusCode).toBe(204);
    expect(await f.unread(member)).toBe(0);
    expect(await f.unread(coach)).toBe(1);
  });

  it('marks up to the item, not after it, and never moves back', async () => {
    const { coach, member } = await f.scenario('2026-12-01');
    const { athleteId } = member;
    const messages: ItemJson[] = [];
    for (const text of ['um', 'dois', 'três']) {
      messages.push(await f.sent(athleteId, coach, text));
    }
    await f.read(athleteId, member, messages[1]!);
    expect(await f.unread(member)).toBe(1);
    await f.read(athleteId, member, messages[0]!);
    expect(await f.unread(member)).toBe(1);
    await f.read(athleteId, member, messages[2]!);
    expect(await f.unread(member)).toBe(0);
  });

  it('does not count a deleted message', async () => {
    const { coach, member } = await f.scenario('2026-12-01');
    const { id } = await f.sent(member.athleteId, coach, 'Oi');
    await call('DELETE', messageUrl(member.athleteId, id), coach);
    expect(await f.unread(member)).toBe(0);
  });

  it('agrees with "Minha semana": reading here reads the comments there, and back', async () => {
    const { coach, member, assignmentId } = await f.scenario('2026-12-01');
    const { athleteId } = member;
    const answerId = await f.insertAnswer(assignmentId, athleteId, '2026-12-01T10:00:00Z');
    const first = await f.insertComment(answerId, member, '2026-12-01T11:00:00Z');
    await f.insertMessage(athleteId, member, '2026-12-01T11:30:00Z');
    const second = await f.insertComment(answerId, member, '2026-12-01T12:00:00Z');
    expect(await f.unread(coach)).toBe(3);
    expect(await staffWeekUnread(coach)).toBe(2);

    // Up to the first comment only.
    await f.read(athleteId, coach, { type: 'training_comment', id: first });
    expect(await f.unread(coach)).toBe(2);
    expect(await staffWeekUnread(coach)).toBe(1);
    await f.read(athleteId, coach, { type: 'training_comment', id: second });
    expect(await f.unread(coach)).toBe(0);
    expect(await staffWeekUnread(coach)).toBe(0);

    // The other way: opening the thread clears it here.
    await f.insertComment(answerId, coach, '2026-12-01T13:00:00Z');
    expect((await f.conversation(member, athleteId)).unreadCount).toBe(1);
    expect(await weekUnread(member, athleteId)).toBe(1);
    await call('GET', `/api/assignments/${assignmentId}/feedback/${athleteId}/comments`, member);
    expect((await f.conversation(member, athleteId)).unreadCount).toBe(0);
    expect(await weekUnread(member, athleteId)).toBe(0);
  });

  it('does not touch the marker of a thread the coach may not read', async () => {
    const s = await f.twoGroups();
    await f.insertComment(s.otherAnswerId, s.member, '2026-12-01T14:00:00Z');
    const last = await f.sent(s.athleteId, s.member, 'Oi');
    await f.read(s.athleteId, s.coach, last);
    const hidden = { type: 'answer_sent', id: s.otherAnswerId };
    expect((await f.read(s.athleteId, s.coach, hidden)).statusCode).toBe(404);
    const markers = await db().execute(
      `select feedback_id from feedback_comment_reads where user_id = '${s.coach.userId}'`,
    );
    expect(markers).toHaveLength(0);
    expect(await f.unread(s.otherCoach)).toBe(2);
  });

  it('still counts a message that arrives after the read item', async () => {
    const { coach, member } = await f.scenario('2026-12-01');
    const { athleteId } = member;
    // The item read is newer than every message by its own instant.
    const answerless = await f.insertAssignment(
      (await f.createTraining(coach)).id,
      { athleteId },
      { date: '2026-12-01', createdBy: coach.userId },
    );
    await f.read(athleteId, member, { type: 'training_assigned', id: answerless });
    await f.insertMessage(athleteId, coach, '2026-12-01T10:00:00Z');
    expect(await f.unread(member)).toBe(1);
    const rows = await db()
      .select()
      .from(chatReads)
      .where(and(eq(chatReads.userId, member.userId), eq(chatReads.athleteId, athleteId)));
    expect(rows).toEqual([]);
  });

  it('answers 400 to an unknown type or a bad id and 404 to a missing item', async () => {
    const member = await athleteCaller();
    const url = readUrl(member.athleteId);
    for (const payload of [
      { type: 'pain', id: MISSING_ID },
      { type: 'message', id: 'x' },
      { type: 'message' },
    ]) {
      expect((await call('PUT', url, member, payload)).statusCode).toBe(400);
    }
    const missing = await call('PUT', url, member, { type: 'message', id: MISSING_ID });
    expect(missing.statusCode).toBe(404);
  });
});

describe('chat: log', () => {
  it('never writes a message, a rejected one or a search to the log', async () => {
    const member = await athleteCaller();
    logLines.length = 0;
    const { id } = await f.sent(member.athleteId, member, SECRET);
    const bad = await f.send(member.athleteId, member, SECRET.repeat(100));
    expect(bad.statusCode).toBe(400);
    expect(bad.payload).not.toContain(SECRET);
    await f.timeline(member.athleteId, member);
    await f.list(member, `?search=${SECRET}`);
    await call('DELETE', messageUrl(member.athleteId, id), member);
    expect(logLines.length).toBeGreaterThan(0);
    expect(logLines.join('')).not.toContain(SECRET);
  });

  it('keeps the message out of the log and the answer when the database fails', async () => {
    const member = await athleteCaller();
    await db().execute(sql`
      create function chat_test_fail() returns trigger language plpgsql
      as $$ begin raise exception 'insert refused'; end $$`);
    await db().execute(sql`
      create trigger chat_test_fail before insert on chat_messages
      for each row execute function chat_test_fail()`);
    try {
      logLines.length = 0;
      const response = await f.send(member.athleteId, member, SECRET);
      expect(response.statusCode).toBe(500);
      expect(response.payload).not.toContain(SECRET);
      expect(logLines.join('')).toContain('insert refused');
      expect(logLines.join('')).not.toContain(SECRET);
    } finally {
      await db().execute(sql`drop function chat_test_fail() cascade`);
    }
  });
});

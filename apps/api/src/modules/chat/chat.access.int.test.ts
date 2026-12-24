import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  chatFixtures,
  conversationUrl,
  LIST_URL,
  messagesUrl,
  messageUrl,
  readUrl,
  UNREAD_URL,
} from '../../../test/helpers/chat-fixtures.js';
import {
  errorOf,
  type AthleteCaller,
  type Caller,
} from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  auditLogs,
  chatMessages,
  chatReads,
  groupCoaches,
  groupMembers,
  people,
  userRoles,
  users,
} from '../../db/schema/index.js';

// Who reads and writes an athlete's conversation (DEV-351): every route, for each caller who must
// not reach it, answers exactly what an athlete that does not exist answers.

const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const NOW = new Date('2026-12-01T15:00:00Z');

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

const f = chatFixtures(db, () => app, 'chat-access');
const { call, caller, athleteCaller, guardianOf, createAthlete, addMember, createGroup } = f;

let coach: Caller;
let groupId: string;
let member: AthleteCaller;
let athleteId: string;
let messageId: string;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
});

beforeEach(async () => {
  coach = await caller(['coach']);
  groupId = await createGroup(coach);
  member = await athleteCaller();
  athleteId = member.athleteId;
  await addMember(groupId, athleteId);
  messageId = await f.insertMessage(athleteId, coach, '2026-12-01T10:00:00Z');
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

/** Every route of one conversation, as `who` calls it. */
const conversationCalls = (who: Caller | null, id: string) =>
  [
    ['timeline', () => call('GET', conversationUrl(id), who)],
    ['send', () => call('POST', messagesUrl(id), who, { clientId: randomUUID(), body: 'Invasão' })],
    ['delete', () => call('DELETE', messageUrl(id, messageId), who)],
    ['read', () => call('PUT', readUrl(id), who, { type: 'message', id: messageId })],
  ] as const;

async function stored() {
  const messages = await db()
    .select({ body: chatMessages.body, deletedAt: chatMessages.deletedAt })
    .from(chatMessages)
    .where(eq(chatMessages.athleteId, athleteId));
  const reads = await db().select().from(chatReads).where(eq(chatReads.athleteId, athleteId));
  const audits = await db().select().from(auditLogs).where(eq(auditLogs.entityId, messageId));
  return { messages, reads: reads.length, audits: audits.length };
}

const UNTOUCHED = { messages: [{ body: 'Mensagem', deletedAt: null }], reads: 0, audits: 0 };

async function expectNoAccess(who: Caller) {
  for (const [name, request] of conversationCalls(who, athleteId)) {
    const denied = await request();
    expect([name, denied.statusCode]).toEqual([name, 404]);
    const missing = await call('GET', conversationUrl(MISSING_ID), who);
    expect([name, denied.json()]).toEqual([name, missing.json()]);
  }
  const listed = await f.list(who, '?limit=50');
  expect(listed.items.map((entry) => entry.athlete.id)).not.toContain(athleteId);
  expect(await f.unread(who)).toBe(0);
  expect(await stored()).toEqual(UNTOUCHED);
}

describe('chat access: denied', () => {
  it('answers 401 on every route without a session', async () => {
    for (const [name, request] of conversationCalls(null, athleteId)) {
      expect([name, (await request()).statusCode]).toEqual([name, 401]);
    }
    expect((await call('GET', LIST_URL, null)).statusCode).toBe(401);
    expect((await call('GET', UNREAD_URL, null)).statusCode).toBe(401);
    expect(await stored()).toEqual(UNTOUCHED);
  });

  it('answers 404 to another athlete, another family, an unrelated coach and no role', async () => {
    const otherChild = await createAthlete();
    const otherCoach = await caller(['coach']);
    await addMember(await createGroup(otherCoach), otherChild);
    for (const who of [
      await athleteCaller(),
      await guardianOf(otherChild),
      otherCoach,
      await caller(),
    ]) {
      await expectNoAccess(who);
    }
  });

  it('takes the conversation from a coach as soon as they leave the group', async () => {
    expect((await f.timeline(athleteId, coach)).items).toHaveLength(1);
    await db().delete(groupCoaches).where(eq(groupCoaches.groupId, groupId));
    await expectNoAccess(coach);
  });

  it('takes the conversation from a coach as soon as the athlete leaves the group', async () => {
    await db()
      .update(groupMembers)
      .set({ leftAt: '2026-12-01' })
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.athleteId, athleteId)));
    await expectNoAccess(coach);
  });

  it('takes the conversation from a coach who loses the coach role', async () => {
    await db().delete(userRoles).where(eq(userRoles.userId, coach.userId));
    await expectNoAccess(coach);
  });

  it('takes the conversation from a guardian who is unlinked', async () => {
    const guardian = await guardianOf(athleteId);
    expect((await f.timeline(athleteId, guardian)).items).toHaveLength(1);
    await db()
      .delete(athleteGuardians)
      .where(eq(athleteGuardians.guardianPersonId, guardian.personId));
    await expectNoAccess(guardian);
  });

  it('answers 404 to staff for an athlete whose person was deleted', async () => {
    const admin = await caller(['admin']);
    await db()
      .update(people)
      .set({ deletedAt: sql`now()` })
      .where(eq(people.id, member.personId));
    for (const [name, request] of conversationCalls(admin, athleteId)) {
      expect([name, (await request()).statusCode]).toEqual([name, 404]);
    }
    expect(await stored()).toEqual(UNTOUCHED);
  });

  it('answers 404 for a message or an item of another conversation', async () => {
    const admin = await caller(['admin']);
    const sibling = await createAthlete();
    const removed = await call('DELETE', messageUrl(sibling, messageId), admin);
    expect(removed.statusCode).toBe(404);
    const marked = await call('PUT', readUrl(sibling), admin, { type: 'message', id: messageId });
    expect(marked.statusCode).toBe(404);
    expect(await stored()).toEqual(UNTOUCHED);
  });
});

describe('chat access: allowed', () => {
  it('shows the same conversation to staff, the coach, the athlete and a guardian', async () => {
    for (const who of [
      await caller(['admin']),
      await caller(['management']),
      coach,
      member,
      await guardianOf(athleteId),
    ]) {
      expect((await f.timeline(athleteId, who)).items.map((item) => item.id)).toEqual([messageId]);
    }
  });

  it('lets staff, the coach and the athlete write while the athlete has a login', async () => {
    for (const who of [await caller(['admin']), await caller(['management']), coach, member]) {
      expect((await f.timeline(athleteId, who)).canPost).toBe(true);
      expect((await f.conversation(who, athleteId)).canPost).toBe(true);
      expect((await f.send(athleteId, who, 'Oi')).statusCode).toBe(201);
    }
  });

  it('keeps a guardian read-only while the athlete has an active login', async () => {
    const guardian = await guardianOf(athleteId);
    expect((await f.timeline(athleteId, guardian)).canPost).toBe(false);
    expect((await f.conversation(guardian, athleteId)).canPost).toBe(false);
    const refused = await f.send(athleteId, guardian, 'Oi');
    expect(refused.statusCode).toBe(403);
    expect(errorOf(refused).code).toBe('chat_read_only');
    expect(await stored()).toEqual(UNTOUCHED);
  });

  it.each(['invited', 'inactive', 'none'] as const)(
    'lets a guardian write when the athlete login is %s',
    async (login) => {
      const child = login === 'none' ? await createAthlete() : athleteId;
      if (login !== 'none') {
        await db().update(users).set({ status: login }).where(eq(users.id, member.userId));
      }
      const guardian = await guardianOf(child);
      expect((await f.timeline(child, guardian)).canPost).toBe(true);
      expect((await f.conversation(guardian, child)).canPost).toBe(true);
      expect((await f.send(child, guardian, 'Oi')).statusCode).toBe(201);
    },
  );

  it('keeps the conversations of two siblings apart for their guardian', async () => {
    const guardian = await guardianOf(athleteId);
    const sibling = await createAthlete();
    await db()
      .insert(athleteGuardians)
      .values({ athleteId: sibling, guardianPersonId: guardian.personId, relationship: 'mother' });
    const mine = await f.sent(sibling, guardian, 'Só do irmão');

    const listed = await f.list(guardian);
    expect(listed.items.map((entry) => [entry.athlete.id, entry.canPost])).toEqual([
      [sibling, true],
      [athleteId, false],
    ]);
    expect((await f.timeline(sibling, guardian)).items.map((item) => item.id)).toEqual([mine.id]);
    expect((await f.timeline(athleteId, guardian)).items.map((item) => item.id)).toEqual([
      messageId,
    ]);
    await f.read(athleteId, guardian, { type: 'message', id: messageId });
    const reads = await db().select().from(chatReads).where(eq(chatReads.userId, guardian.userId));
    expect(reads.map((row) => row.athleteId)).toEqual([athleteId]);
  });
});

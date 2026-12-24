import { drizzle } from 'drizzle-orm/postgres-js';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  chatFixtures,
  conversationUrl,
  LIST_URL,
  PAIN,
  type ItemJson,
} from '../../../test/helpers/chat-fixtures.js';
import { errorOf, feedbackFixtures } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  people,
  trainingAssignmentExclusions,
  trainingAssignments,
  trainingFeedbackComments,
} from '../../db/schema/index.js';
import * as schema from '../../db/schema/index.js';

// The timeline and the list of conversations (DEV-351): what is merged, in which order, how it
// pages, and what never appears in it.

const NOW = new Date('2026-12-01T15:00:00Z');

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

// The same database through a client that counts the statements it runs.
let countingClient: ReturnType<typeof postgres>;
let countingApp: FastifyInstance;
let statements = 0;

const f = chatFixtures(db, () => app, 'chat-timeline');
const { call, caller, athleteCaller, createAthlete, addMember, createGroup } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
  countingClient = postgres(database.url, { max: 5 });
  countingApp = await buildApp({
    config: testConfig(database.url),
    db: drizzle(countingClient, { schema, logger: { logQuery: () => void statements++ } }),
    now: () => NOW,
    email: { worker: false },
  });
});

afterAll(async () => {
  await countingApp.close();
  await countingClient.end();
  await app.close();
  await connection.close();
  await database.stop();
});

const ids = (items: readonly ItemJson[]) => items.map((item) => item.id);
const setAssignedAt = (assignmentId: string, at: string) =>
  db()
    .update(trainingAssignments)
    .set({ createdAt: new Date(at) })
    .where(eq(trainingAssignments.id, assignmentId));

describe('chat timeline: items', () => {
  it('merges the training, the answer, its comments and the messages, oldest first', async () => {
    const { coach, member, assignmentId } = await f.scenario('2026-12-01');
    const { athleteId } = member;
    await setAssignedAt(assignmentId, '2026-11-30T10:00:00Z');
    const answerId = await f.insertAnswer(assignmentId, athleteId, '2026-12-01T10:00:00Z');
    const messageId = await f.insertMessage(athleteId, member, '2026-12-01T11:00:00Z', {
      body: 'Terminei!',
    });
    const commentId = await f.insertComment(answerId, coach, '2026-12-01T12:00:00Z', 'Boa!');

    const page = await f.timeline(athleteId, coach);
    const assignment = {
      id: assignmentId,
      date: '2026-12-01',
      title: expect.stringContaining('Treino') as string,
    };
    expect(page).toEqual({
      athlete: { id: athleteId, fullName: expect.any(String) as string },
      canPost: true,
      olderCursor: null,
      newerCursor: expect.any(String) as string,
      hasNewer: false,
      items: [
        {
          type: 'training_assigned',
          id: assignmentId,
          at: '2026-11-30T10:00:00.000Z',
          assignment,
        },
        {
          type: 'answer_sent',
          id: answerId,
          at: '2026-12-01T10:00:00.000Z',
          assignment,
          completed: true,
          effort: 7,
          canComment: true,
        },
        {
          type: 'message',
          id: messageId,
          at: '2026-12-01T11:00:00.000Z',
          author: { userId: member.userId, name: expect.any(String) as string },
          body: 'Terminei!',
          deletedAt: null,
          clientId: null,
          canDelete: false,
        },
        {
          type: 'training_comment',
          id: commentId,
          at: '2026-12-01T12:00:00.000Z',
          assignment,
          author: { userId: coach.userId, name: expect.any(String) as string },
          body: 'Boa!',
          editedAt: null,
          deletedAt: null,
        },
      ],
    });
  });

  it('keeps pain, its location, the mood and the free text of the answer out', async () => {
    const { coach, member, athleteId } = await f.twoGroups();
    const admin = await caller(['admin']);
    for (const who of [coach, member, admin]) {
      const page = await call('GET', conversationUrl(athleteId), who);
      const listed = await call('GET', `${LIST_URL}?limit=50`, who);
      expect(page.payload).toContain('answer_sent');
      for (const payload of [page.payload, listed.payload]) {
        expect(payload).not.toContain(PAIN.painLocation);
        expect(payload).not.toContain(PAIN.comment);
        expect(payload).not.toMatch(/pain|mood/i);
      }
    }
  });

  it('hides the answers and comments of another group from a coach, not its training', async () => {
    const s = await f.twoGroups();
    const mine = await f.insertComment(s.answerId, s.member, '2026-12-01T13:30:00Z');
    const theirs = await f.insertComment(
      s.otherAnswerId,
      s.otherCoach,
      '2026-12-01T14:00:00Z',
      'só do outro grupo',
    );
    const seen = await f.timeline(s.athleteId, s.coach);
    expect(ids(seen.items).sort()).toEqual(
      [s.answerId, mine, s.assignmentId, s.otherAssignmentId].sort(),
    );
    // The preview and the unread count follow the same rule.
    const listed = await call('GET', LIST_URL, s.coach);
    expect(listed.payload).not.toContain('só do outro grupo');
    expect(listed.payload).not.toContain(s.otherAnswerId);
    expect((await f.conversation(s.coach, s.athleteId)).unreadCount).toBe(1);
    expect(await f.unread(s.coach)).toBe(1);

    for (const who of [s.member, await caller(['management'])]) {
      const all = ids((await f.timeline(s.athleteId, who)).items);
      expect(all).toEqual(expect.arrayContaining([s.otherAnswerId, theirs]));
    }
  });

  it('shows only the trainings that reach the athlete, future ones as the week does', async () => {
    const coach = await caller(['coach']);
    const groupId = await createGroup(coach);
    const { athleteId } = await athleteCaller();
    await addMember(groupId, athleteId, '2026-12-01');
    const training = await f.createTraining(coach);
    const on = (date: string) =>
      f.insertAssignment(training.id, { groupId }, { date, createdBy: coach.userId });
    const before = await on('2026-11-30');
    const today = await on('2026-12-01');
    const future = await on('2026-12-20');
    const excluded = await on('2026-12-02');
    await db()
      .insert(trainingAssignmentExclusions)
      .values({ assignmentId: excluded, athleteId, reason: null });

    const admin = await caller(['admin']);
    expect(ids((await f.timeline(athleteId, admin)).items).sort()).toEqual([today, future].sort());
    expect(before).not.toBe(today);

    await db().update(athletes).set({ status: 'inactive' }).where(eq(athletes.id, athleteId));
    expect(ids((await f.timeline(athleteId, admin)).items)).toEqual([today]);
  });

  it('blanks a deleted training comment', async () => {
    const { coach, member, assignmentId } = await f.scenario('2026-12-01');
    const answerId = await f.insertAnswer(assignmentId, member.athleteId, '2026-12-01T10:00:00Z');
    const commentId = await f.insertComment(answerId, coach, '2026-12-01T12:00:00Z');
    await db()
      .update(trainingFeedbackComments)
      .set({ body: '', deletedAt: sql`now()`, deletedBy: coach.userId })
      .where(eq(trainingFeedbackComments.id, commentId));
    const item = (await f.timeline(member.athleteId, member)).items.find(
      (entry) => entry.id === commentId,
    );
    expect(item).toMatchObject({ body: null, deletedAt: expect.any(String) as string });
  });
});

describe('chat timeline: order and paging', () => {
  it('orders equal instants the same way on every page', async () => {
    const { coach, member, assignmentId } = await f.scenario('2026-12-01');
    const { athleteId } = member;
    const at = '2026-12-01T10:00:00Z';
    await setAssignedAt(assignmentId, at);
    const answerId = await f.insertAnswer(assignmentId, athleteId, at);
    const comments = [
      await f.insertComment(answerId, coach, at),
      await f.insertComment(answerId, member, at),
    ].sort();
    const messages = await Promise.all([1, 2, 3].map(() => f.insertMessage(athleteId, coach, at)));
    const expected = [assignmentId, answerId, ...comments, ...messages.sort()];

    expect(ids((await f.timeline(athleteId, coach)).items)).toEqual(expected);

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const query: string = `?limit=2${cursor ? `&before=${cursor}` : ''}`;
      const page = await f.timeline(athleteId, coach, query);
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.unshift(...ids(page.items));
      cursor = page.olderCursor;
    } while (cursor);
    expect(seen).toEqual(expected);
  });

  it('pages both ways while new items arrive, with no gap', async () => {
    const { coach, member, assignmentId } = await f.scenario('2026-12-01');
    const { athleteId } = member;
    await setAssignedAt(assignmentId, '2026-11-30T00:00:00Z');
    const old: string[] = [assignmentId];
    for (let minute = 10; minute < 17; minute++) {
      old.push(await f.insertMessage(athleteId, member, `2026-12-01T10:${minute}:00Z`));
    }
    const first = await f.timeline(athleteId, coach, '?limit=3');
    expect(ids(first.items)).toEqual(old.slice(-3));

    const arrived = [
      (await f.sent(athleteId, member, 'nova 1')).id,
      (await f.sent(athleteId, coach, 'nova 2')).id,
      (await f.sent(athleteId, member, 'nova 3')).id,
    ];

    // Older pages do not move when something new arrives.
    const second = await f.timeline(athleteId, coach, `?limit=3&before=${first.olderCursor}`);
    const third = await f.timeline(athleteId, coach, `?limit=3&before=${second.olderCursor}`);
    expect([...ids(third.items), ...ids(second.items)]).toEqual(old.slice(0, 5));
    expect(third.olderCursor).toBeNull();

    // Newer ones come in order, in pages, until there is nothing left.
    const newer = await f.timeline(athleteId, coach, `?limit=2&after=${first.newerCursor}`);
    expect(ids(newer.items)).toEqual(arrived.slice(0, 2));
    expect(newer.hasNewer).toBe(true);
    const rest = await f.timeline(athleteId, coach, `?limit=2&after=${newer.newerCursor}`);
    expect(ids(rest.items)).toEqual(arrived.slice(2));
    expect(rest.hasNewer).toBe(false);

    // What comes later is found from the last cursor.
    const last = (await f.sent(athleteId, member, 'nova 4')).id;
    const poll = await f.timeline(athleteId, coach, `?after=${rest.newerCursor}`);
    expect(ids(poll.items)).toContain(last);
  });

  it('still returns a comment that was committed after a later item was polled', async () => {
    const { coach, member, assignmentId } = await f.scenario('2026-12-01');
    const { athleteId } = member;
    const answerId = await f.insertAnswer(assignmentId, athleteId, '2026-12-01T10:00:00Z');
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    let inserted: (id: string) => void = () => {};
    const insertedId = new Promise<string>((resolve) => (inserted = resolve));
    const slow = db().transaction(async (tx) => {
      const [row] = await tx
        .insert(trainingFeedbackComments)
        .values({ feedbackId: answerId, authorUserId: coach.userId, body: 'atrasado' })
        .returning({ id: trainingFeedbackComments.id });
      inserted(row!.id);
      await released;
    });
    const lateId = await insertedId;
    await f.sent(athleteId, member, 'depois do comentário, visível antes');
    const polled = await f.timeline(athleteId, coach);
    expect(ids(polled.items)).not.toContain(lateId);
    release();
    await slow;
    const next = await f.timeline(athleteId, coach, `?after=${polled.newerCursor}`);
    expect(ids(next.items)).toContain(lateId);
  });

  it('gives an empty conversation a cursor the first message is found from', async () => {
    const member = await athleteCaller();
    const empty = await f.timeline(member.athleteId, member);
    expect(empty).toMatchObject({ items: [], olderCursor: null, hasNewer: false });
    const { id } = await f.sent(member.athleteId, member, 'Primeira');
    const poll = await f.timeline(member.athleteId, member, `?after=${empty.newerCursor}`);
    expect(ids(poll.items)).toEqual([id]);
  });

  it('answers 400 to a bad cursor, limit, id or both cursors at once', async () => {
    const member = await athleteCaller();
    const { newerCursor } = await f.timeline(member.athleteId, member);
    const forged = (at: string) =>
      Buffer.from(JSON.stringify({ at, rank: 1, id: member.athleteId })).toString('base64url');
    for (const query of [
      '?before=nope',
      `?after=${forged('x')}`,
      `?after=${forged('2026-02-31T00:00:00.000000Z')}`,
      `?before=${forged('0000-01-01T00:00:00.000000Z')}`,
      '?limit=0',
      '?limit=101',
      '?limit=x',
      `?before=${newerCursor}&after=${newerCursor}`,
    ]) {
      const response = await call('GET', `${conversationUrl(member.athleteId)}${query}`, member);
      expect([query, response.statusCode]).toEqual([query, 400]);
      expect(errorOf(response).code).toBe('validation_failed');
    }
    expect((await call('GET', conversationUrl('abc'), member)).statusCode).toBe(400);
  });
});

describe('chat list', () => {
  /** A coach with `count` athletes in one group, named so that a search finds only them. */
  async function roster(count: number, tag: string) {
    const coach = await caller(['coach']);
    const groupId = await createGroup(coach);
    const members: string[] = [];
    for (let i = 0; i < count; i++) {
      const [person] = await db()
        .insert(people)
        .values({ fullName: `${tag} ${String(i).padStart(2, '0')}` })
        .returning({ id: people.id });
      const athleteId = await createAthlete(person!.id);
      await addMember(groupId, athleteId);
      members.push(athleteId);
    }
    return { coach, groupId, members };
  }

  it('lists the most recent first, then who has nothing yet by name, in pages', async () => {
    const { coach, members } = await roster(5, 'Lista');
    await f.insertMessage(members[3]!, coach, '2026-12-01T10:00:00Z', { body: 'antiga' });
    await f.insertMessage(members[1]!, coach, '2026-12-01T11:00:00Z', { body: 'primeira' });
    await f.insertMessage(members[1]!, coach, '2026-12-01T12:00:00Z', { body: 'recente' });

    const all = await f.list(coach);
    const order = [members[1], members[3], members[0], members[2], members[4]];
    expect(all.items.map((entry) => entry.athlete.id)).toEqual(order);
    expect(all.items.map((entry) => entry.lastItem?.body ?? null)).toEqual([
      'recente',
      'antiga',
      null,
      null,
      null,
    ]);
    expect(all.items.every((entry) => entry.canPost)).toBe(true);
    expect(all.nextCursor).toBeNull();

    const paged: string[] = [];
    let cursor: string | null = null;
    do {
      const query: string = `?limit=2${cursor ? `&cursor=${cursor}` : ''}`;
      const page = await f.list(coach, query);
      paged.push(...page.items.map((entry) => entry.athlete.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(paged).toEqual(order);
  });

  it('pages conversations whose last item has the same instant', async () => {
    const { coach, groupId, members } = await roster(5, 'Empate');
    const training = await f.createTraining(coach);
    await f.insertAssignment(training.id, { groupId }, { date: '2026-12-02' });
    const paged: string[] = [];
    let cursor: string | null = null;
    do {
      const query: string = `?limit=2${cursor ? `&cursor=${cursor}` : ''}`;
      const page = await f.list(coach, query);
      paged.push(...page.items.map((entry) => entry.athlete.id));
      expect(page.items.every((entry) => entry.lastItem?.type === 'training_assigned')).toBe(true);
      cursor = page.nextCursor;
    } while (cursor);
    expect(paged).toEqual(members);
  });

  it('finds an athlete with no message by name, and never by a wildcard or a CPF', async () => {
    const { coach, members } = await roster(2, 'Joãozinho 100%');
    const admin = await caller(['admin']);
    const search = (who: typeof coach, text: string) =>
      f.list(who, `?search=${encodeURIComponent(text)}`);
    for (const who of [coach, admin]) {
      const found = await search(who, 'joãozinho 100% 01');
      expect(found.items).toEqual([
        {
          athlete: { id: members[1], fullName: 'Joãozinho 100% 01' },
          canPost: true,
          unreadCount: 0,
          lastItem: null,
        },
      ]);
    }
    expect((await search(coach, '_oãozinho')).items).toEqual([]);
    await db()
      .update(people)
      .set({ cpf: '12345678909' })
      .where(
        eq(
          people.id,
          sql`(select person_id from ${athletes} where ${athletes.id} = ${members[0]!})`,
        ),
      );
    expect((await search(admin, '12345678909')).items).toEqual([]);
    // Another coach searching the same name finds nobody.
    expect((await search(await caller(['coach']), 'joãozinho')).items).toEqual([]);
  });

  it('answers 400 to a bad cursor, limit or search', async () => {
    const coach = await caller(['coach']);
    for (const query of [
      '?cursor=nope',
      '?limit=0',
      '?search=a%00b',
      '?limit=51',
      `?search=${'a'.repeat(101)}`,
    ]) {
      expect([query, (await call('GET', `${LIST_URL}${query}`, coach)).statusCode]).toEqual([
        query,
        400,
      ]);
    }
  });
});

describe('chat queries', () => {
  it('runs the same number of queries for one item and for many', async () => {
    const counted = feedbackFixtures(db, () => countingApp, 'chat-count');
    const s = await f.twoGroups();
    const admin = await caller(['admin']);
    const urls = [conversationUrl(s.athleteId), LIST_URL, '/api/chat/unread-count'];
    const measure = async () => {
      const totals: number[] = [];
      for (const who of [s.coach, s.member, admin]) {
        for (const url of urls) {
          statements = 0;
          expect((await counted.call('GET', url, who)).statusCode).toBe(200);
          totals.push(statements);
        }
      }
      return totals;
    };
    const few = await measure();
    expect(Math.min(...few)).toBeGreaterThan(1);

    for (let i = 0; i < 20; i++) {
      const at = `2026-12-01T14:${String(i + 10)}:00Z`;
      await f.insertMessage(s.athleteId, s.member, at);
      await f.insertComment(s.answerId, s.coach, at);
      await f.insertAssignment(s.training.id, { groupId: s.groupId }, { date: '2026-12-03' });
      const extra = await createAthlete();
      await addMember(s.groupId, extra);
      await f.insertMessage(extra, s.coach, at);
    }
    expect(await measure()).toEqual(few);
  });
});

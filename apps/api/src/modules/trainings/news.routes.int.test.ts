import { asc, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  feedbackCommentReads,
  trainingFeedbackComments,
  trainingFeedbacks,
  trainingViews,
} from '../../db/schema/index.js';

// News badges (DEV-178, M10 D2, amending M5-D22): the badges count what is new in the last 14
// days and the next 7 (Rio Verde calendar days, both ends included), not only the current week,
// under the same rules as the week views: reach, the caller's own seen marker, unread comments
// and `feedback.read`.

const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const NOON = new Date('2026-12-14T15:00:00Z');
const TODAY = '2026-12-14';
// The window of TODAY: from 2026-11-30 to 2026-12-21.
const FROM = '2026-11-30';
const TO = '2026-12-21';

let now = NOON;
let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'news');
const { call, caller, athleteCaller, guardianOf, addMember, createAthlete, insertAssignment } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    now: () => now,
  });
});

afterEach(() => {
  now = NOON;
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

// Helpers

interface AthleteNews {
  athleteId: string;
  from: string;
  to: string;
  unopened: number;
  unreadComments: number;
  total: number;
  firstNewsDate: string | null;
  firstNewsWeek: string | null;
}

interface StaffNews {
  from: string;
  to: string;
  unreadComments: number;
  total: number;
  firstNewsDate: string | null;
  firstNewsWeek: string | null;
}

const athleteNewsUrl = (athleteId: string) => `/api/athletes/${athleteId}/news`;

async function athleteNews(athleteId: string, who: Caller): Promise<AthleteNews> {
  const response = await call('GET', athleteNewsUrl(athleteId), who);
  expect(response.statusCode).toBe(200);
  return response.json<AthleteNews>();
}

async function staffNews(who: Caller): Promise<StaffNews> {
  const response = await call('GET', '/api/assignments/news', who);
  expect(response.statusCode).toBe(200);
  return response.json<StaffNews>();
}

/** A group with a coach and a member who can log in, and one assignment `date` of the group. */
async function setup(date = TODAY) {
  const context = await f.scenario(date);
  /** Another assignment of the same training and group. */
  const assign = (on: string) =>
    insertAssignment(
      context.training.id,
      { groupId: context.groupId },
      { date: on, createdBy: context.coach.userId },
    );
  return { ...context, assign };
}

/** A comment written by `authorUserId` under the athlete's answer to the assignment. */
async function commentOn(
  assignmentId: string,
  athleteId: string,
  authorUserId: string,
  options: { createdAt?: Date; deleted?: boolean } = {},
): Promise<void> {
  const [existing] = await db()
    .select({ id: trainingFeedbacks.id })
    .from(trainingFeedbacks)
    .where(
      sql`${trainingFeedbacks.assignmentId} = ${assignmentId} and ${trainingFeedbacks.athleteId} = ${athleteId}`,
    );
  const feedbackId =
    existing?.id ??
    (
      await db()
        .insert(trainingFeedbacks)
        .values({ assignmentId, athleteId, completed: true })
        .returning({ id: trainingFeedbacks.id })
    )[0]!.id;
  await db()
    .insert(trainingFeedbackComments)
    .values({
      feedbackId,
      authorUserId,
      body: options.deleted ? '' : 'Bom trabalho',
      ...(options.createdAt ? { createdAt: options.createdAt } : {}),
      ...(options.deleted ? { deletedAt: new Date(), deletedBy: authorUserId } : {}),
    });
}

const open = (assignmentId: string, who: Caller, athleteId?: string) =>
  call(
    'POST',
    `/api/assignments/${assignmentId}/seen${athleteId === undefined ? '' : `?athleteId=${athleteId}`}`,
    who,
  );

const readThread = (assignmentId: string, athleteId: string, who: Caller) =>
  call('GET', `/api/assignments/${assignmentId}/feedback/${athleteId}/comments`, who);

/** Every row a news request must leave alone. */
async function markers() {
  const [views, reads] = await Promise.all([
    db()
      .select()
      .from(trainingViews)
      .orderBy(
        asc(trainingViews.userId),
        asc(trainingViews.assignmentId),
        asc(trainingViews.athleteId),
      ),
    db()
      .select()
      .from(feedbackCommentReads)
      .orderBy(asc(feedbackCommentReads.userId), asc(feedbackCommentReads.feedbackId)),
  ]);
  return { views, reads };
}

// Tests

describe('GET /api/athletes/:id/news: the window', () => {
  it('counts the trainings of the last 14 days and the next 7, both ends included', async () => {
    const { member, assign } = await setup();
    await assign('2026-11-29'); // one day before the window
    await assign(FROM);
    await assign(TO);
    await assign('2026-12-22'); // one day after the window

    const news = await athleteNews(member.athleteId, member);
    expect(news).toMatchObject({
      athleteId: member.athleteId,
      from: FROM,
      to: TO,
      unopened: 3, // FROM, today and TO
      unreadComments: 0,
      total: 3,
    });
  });

  it('counts a training of a week that is not the current one', async () => {
    const { member, assign } = await setup('2026-11-02'); // far outside the window
    await assign('2026-12-03'); // two weeks back: W49
    await assign('2026-12-21'); // next week: W52

    const news = await athleteNews(member.athleteId, member);
    expect(news.unopened).toBe(2);
  });

  it('follows the Rio Verde day: late on the 14th UTC-wise is still the 14th', async () => {
    const { member, assign } = await setup();
    await assign('2026-11-30');
    await assign('2026-12-21');
    await assign('2026-12-22');

    now = new Date('2026-12-15T02:00:00Z'); // 23:00 on the 14th in Rio Verde
    expect(await athleteNews(member.athleteId, member)).toMatchObject({
      from: '2026-11-30',
      to: '2026-12-21',
      unopened: 3,
    });

    now = new Date('2026-12-15T03:00:00Z'); // midnight: the 15th began
    expect(await athleteNews(member.athleteId, member)).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-22',
      unopened: 3, // today, 12-21 and 12-22; 11-30 left the window
    });
  });

  it('counts only what reaches the athlete, like the week view', async () => {
    const { groupId, assign } = await setup();
    const late = await athleteCaller();
    await addMember(groupId, late.athleteId, '2026-12-10'); // joined after the first ones
    await assign('2026-12-02');
    await assign('2026-12-21');

    const news = await athleteNews(late.athleteId, late);
    expect(news.unopened).toBe(2); // today and 12-21; 12-02 never reached them
    const week = await call('GET', `/api/athletes/${late.athleteId}/week?week=2026-W51`, late);
    expect(week.json<{ assignments: unknown[] }>().assignments).toHaveLength(1);
  });
});

describe('GET /api/athletes/:id/news: unopened trainings', () => {
  it('stops counting a training the caller opened', async () => {
    const { member, assignmentId, assign } = await setup();
    await assign('2026-12-02');
    expect((await athleteNews(member.athleteId, member)).unopened).toBe(2);

    expect((await open(assignmentId, member)).statusCode).toBe(204);
    expect((await athleteNews(member.athleteId, member)).unopened).toBe(1);
  });

  it('keeps one marker per person: a guardian who has not opened it still counts it', async () => {
    const { member, assignmentId } = await setup();
    const guardian = await guardianOf(member.athleteId);
    await open(assignmentId, member);

    expect((await athleteNews(member.athleteId, member)).unopened).toBe(0);
    expect((await athleteNews(member.athleteId, guardian)).unopened).toBe(1);
  });
});

describe('GET /api/athletes/:id/news: unread comments', () => {
  it('counts the comments of others in the window, not the ones outside it', async () => {
    const { member, coach, assignmentId, assign } = await setup();
    const monday = await assign(FROM);
    const before = await assign('2026-11-29');
    for (const id of [assignmentId, monday, before]) await open(id, member);
    await commentOn(assignmentId, member.athleteId, coach.userId);
    await commentOn(assignmentId, member.athleteId, coach.userId);
    await commentOn(monday, member.athleteId, coach.userId);
    await commentOn(before, member.athleteId, coach.userId);

    const news = await athleteNews(member.athleteId, member);
    expect(news).toMatchObject({ unopened: 0, unreadComments: 3, total: 3 });
  });

  it('stops counting a thread once the caller read it', async () => {
    const { member, coach, assignmentId } = await setup();
    await open(assignmentId, member);
    await commentOn(assignmentId, member.athleteId, coach.userId);
    expect((await athleteNews(member.athleteId, member)).unreadComments).toBe(1);

    expect((await readThread(assignmentId, member.athleteId, member)).statusCode).toBe(200);
    expect((await athleteNews(member.athleteId, member)).unreadComments).toBe(0);
  });

  it('counts a comment written after the thread was read', async () => {
    const { member, coach, assignmentId } = await setup();
    await open(assignmentId, member);
    await commentOn(assignmentId, member.athleteId, coach.userId, {
      createdAt: new Date('2026-12-13T12:00:00Z'),
    });
    await readThread(assignmentId, member.athleteId, member);
    await commentOn(assignmentId, member.athleteId, coach.userId, {
      createdAt: new Date('2026-12-14T12:00:00Z'),
    });

    expect((await athleteNews(member.athleteId, member)).unreadComments).toBe(1);
  });

  it('never counts the caller’s own comments or a deleted one', async () => {
    const { member, coach, assignmentId } = await setup();
    await open(assignmentId, member);
    await commentOn(assignmentId, member.athleteId, member.userId);
    await commentOn(assignmentId, member.athleteId, coach.userId, { deleted: true });

    expect((await athleteNews(member.athleteId, member)).unreadComments).toBe(0);
  });

  it('shows the same news to a linked guardian as to the athlete', async () => {
    const { member, coach, assignmentId } = await setup();
    const guardian = await guardianOf(member.athleteId);
    await open(assignmentId, guardian);
    await commentOn(assignmentId, member.athleteId, coach.userId);

    expect(await athleteNews(member.athleteId, guardian)).toMatchObject({
      unopened: 0,
      unreadComments: 1,
    });
  });
});

describe('GET /api/athletes/:id/news: which week holds the news', () => {
  it('names the date and the ISO week of the earliest item with news', async () => {
    const { member, assignmentId, assign } = await setup();
    const earlier = await assign('2026-12-02'); // week 2026-W49
    await assign('2026-12-18'); // week 2026-W51

    expect(await athleteNews(member.athleteId, member)).toMatchObject({
      firstNewsDate: '2026-12-02',
      firstNewsWeek: '2026-W49',
    });

    await open(earlier, member);
    await open(assignmentId, member);
    expect(await athleteNews(member.athleteId, member)).toMatchObject({
      firstNewsDate: '2026-12-18',
      firstNewsWeek: '2026-W51',
    });
  });

  it('counts an unread comment on an opened training as news of its date', async () => {
    const { member, coach, assign } = await setup();
    const sunday = await assign('2026-12-06'); // a Sunday: week 2026-W49
    await open(sunday, member);
    await commentOn(sunday, member.athleteId, coach.userId);

    expect(await athleteNews(member.athleteId, member)).toMatchObject({
      unopened: 1, // today's
      unreadComments: 1,
      firstNewsDate: '2026-12-06',
      firstNewsWeek: '2026-W49',
    });
  });

  it('answers null when nothing is new', async () => {
    const { member, assignmentId } = await setup();
    await open(assignmentId, member);

    expect(await athleteNews(member.athleteId, member)).toMatchObject({
      total: 0,
      firstNewsDate: null,
      firstNewsWeek: null,
    });
  });
});

describe('GET /api/athletes/:id/news: who may count', () => {
  it('answers 401 without a session', async () => {
    const before = await markers();
    const response = await call('GET', athleteNewsUrl(MISSING_ID), null);
    expect(response.statusCode).toBe(401);
    expect(await markers()).toEqual(before);
  });

  it('answers 400 for an id that is not a UUID', async () => {
    const who = await caller();
    const response = await call('GET', '/api/athletes/not-a-uuid/news', who);
    expect(response.statusCode).toBe(400);
  });

  it('answers 404 for an athlete that does not exist', async () => {
    const who = await caller(['management']);
    const response = await call('GET', athleteNewsUrl(MISSING_ID), who);
    expect(response.statusCode).toBe(404);
  });

  it.each([
    ['another athlete', () => athleteCaller()],
    ['the guardian of another athlete', async () => guardianOf(await createAthlete())],
    ['a user with no role at all', () => caller()],
    ['a coach who does not coach the athlete', () => caller(['coach'])],
  ])('answers 404 to %s and counts nothing', async (_name, outsider) => {
    const { member, coach, assignmentId } = await setup();
    await commentOn(assignmentId, member.athleteId, coach.userId);
    const who = await outsider();
    const before = await markers();

    const response = await call('GET', athleteNewsUrl(member.athleteId), who);
    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain('unreadComments');
    expect(await markers()).toEqual(before);
  });

  it('lets the coach of the athlete count, by their own markers', async () => {
    const { member, coach } = await setup();
    expect((await athleteNews(member.athleteId, coach)).unopened).toBe(1);
  });

  it('lets management count, by their own markers', async () => {
    const { member } = await setup();
    const management = await caller(['management']);
    expect((await athleteNews(member.athleteId, management)).unopened).toBe(1);
  });

  it('only reads: a news request leaves every marker as it was', async () => {
    const { member, coach, assignmentId } = await setup();
    await commentOn(assignmentId, member.athleteId, coach.userId);
    const before = await markers();

    await athleteNews(member.athleteId, member);
    expect(await markers()).toEqual(before);
  });
});

describe('GET /api/assignments/news: the staff badge', () => {
  /** The member answered; a comment of theirs is waiting for the coach. */
  async function withMemberComment(date: string, createdAt?: Date) {
    const context = await setup(date);
    await commentOn(
      context.assignmentId,
      context.member.athleteId,
      context.member.userId,
      createdAt ? { createdAt } : {},
    );
    return context;
  }

  it('answers 401 without a session', async () => {
    const response = await call('GET', '/api/assignments/news', null);
    expect(response.statusCode).toBe(401);
  });

  it.each([
    ['an athlete', () => athleteCaller()],
    ['a guardian', async () => guardianOf(await createAthlete())],
    ['a user with no role', () => caller()],
  ])('answers 403 to %s', async (_name, who) => {
    const before = await markers();
    const response = await call('GET', '/api/assignments/news', await who());
    expect(response.statusCode).toBe(403);
    expect(await markers()).toEqual(before);
  });

  it('counts the unread comments of the window under the assignments the coach manages', async () => {
    const context = await withMemberComment(TODAY);
    const monday = await context.assign(FROM);
    const before = await context.assign('2026-11-29');
    const after = await context.assign('2026-12-22');
    for (const id of [monday, before, after]) {
      await commentOn(id, context.member.athleteId, context.member.userId);
    }

    const news = await staffNews(context.coach);
    expect(news).toMatchObject({ from: FROM, to: TO, unreadComments: 2, total: 2 });
  });

  it('counts nothing of another coach’s group', async () => {
    await withMemberComment(TODAY);
    const stranger = await caller(['coach']);

    expect(await staffNews(stranger)).toMatchObject({ unreadComments: 0, total: 0 });
  });

  it('counts for management too, and not their own comments', async () => {
    const context = await withMemberComment(TODAY);
    await commentOn(context.assignmentId, context.member.athleteId, context.coach.userId);
    const management = await caller(['management']);

    const news = await staffNews(management);
    expect(news.unreadComments).toBeGreaterThanOrEqual(1);
    // The coach's own comment is not news to the coach.
    expect(await staffNews(context.coach)).toMatchObject({ unreadComments: 1 });
  });

  it('stops counting a thread once the manager read it', async () => {
    const context = await withMemberComment(TODAY);
    expect((await staffNews(context.coach)).unreadComments).toBe(1);

    const read = await readThread(context.assignmentId, context.member.athleteId, context.coach);
    expect(read.statusCode).toBe(200);
    expect((await staffNews(context.coach)).unreadComments).toBe(0);
  });

  it('names the date and the ISO week of the earliest assignment with news', async () => {
    const context = await withMemberComment(TODAY);
    const earlier = await context.assign('2026-12-02');
    await commentOn(earlier, context.member.athleteId, context.member.userId);

    expect(await staffNews(context.coach)).toMatchObject({
      unreadComments: 2,
      firstNewsDate: '2026-12-02',
      firstNewsWeek: '2026-W49',
    });
  });

  it('answers null when nothing is new', async () => {
    const coach = await caller(['coach']);
    expect(await staffNews(coach)).toMatchObject({
      total: 0,
      firstNewsDate: null,
      firstNewsWeek: null,
    });
  });
});

describe('the seen marker is kept per athlete reached', () => {
  /** A guardian of two siblings who are in the same group, with one assignment of it. */
  async function siblings() {
    const context = await setup();
    const sibling = await createAthlete();
    await addMember(context.groupId, sibling);
    const guardian = await caller();
    for (const athleteId of [context.member.athleteId, sibling]) {
      await db()
        .insert(athleteGuardians)
        .values({ athleteId, guardianPersonId: guardian.personId, relationship: 'mother' });
    }
    return { ...context, guardian, first: context.member.athleteId, second: sibling };
  }

  const weekOf = async (athleteId: string, who: Caller) => {
    const response = await call('GET', `/api/athletes/${athleteId}/week?week=2026-W51`, who);
    expect(response.statusCode).toBe(200);
    return response.json<{ assignments: { id: string; seen: boolean }[] }>();
  };

  it('keeps "Novo" on the sibling when the guardian opens the training for one athlete', async () => {
    const { guardian, assignmentId, first, second } = await siblings();

    expect((await open(assignmentId, guardian, first)).statusCode).toBe(204);

    expect((await athleteNews(first, guardian)).unopened).toBe(0);
    expect((await athleteNews(second, guardian)).unopened).toBe(1);
    expect((await weekOf(first, guardian)).assignments[0]?.seen).toBe(true);
    expect((await weekOf(second, guardian)).assignments[0]?.seen).toBe(false);
  });

  it('keeps one row per user, assignment and athlete when opened twice', async () => {
    const { guardian, assignmentId, first } = await siblings();

    await open(assignmentId, guardian, first);
    await open(assignmentId, guardian, first);

    const views = (await markers()).views.filter((row) => row.userId === guardian.userId);
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ userId: guardian.userId, assignmentId, athleteId: first });
  });

  it('marks every athlete the caller acts for and the assignment reaches when none is named', async () => {
    const { guardian, assignmentId, first, second } = await siblings();

    expect((await open(assignmentId, guardian)).statusCode).toBe(204);

    expect((await athleteNews(first, guardian)).unopened).toBe(0);
    expect((await athleteNews(second, guardian)).unopened).toBe(0);
    const views = (await markers()).views.filter((row) => row.userId === guardian.userId);
    expect(views.map((row) => row.athleteId).sort()).toEqual([first, second].sort());
  });

  it('marks an athlete for their own login only, not for the guardian', async () => {
    const { member, guardian, assignmentId, first } = await siblings();

    await open(assignmentId, member, first);

    expect((await athleteNews(first, member)).unopened).toBe(0);
    expect((await athleteNews(first, guardian)).unopened).toBe(1);
  });

  it('marks the athletes the manager can read when a manager opens it without naming one', async () => {
    const { coach, assignmentId, first, second } = await siblings();

    expect((await open(assignmentId, coach)).statusCode).toBe(204);

    expect((await athleteNews(first, coach)).unopened).toBe(0);
    expect((await athleteNews(second, coach)).unopened).toBe(0);
  });

  it('answers 404 for an athlete the assignment does not reach or the caller may not read', async () => {
    const { guardian, coach, assignmentId } = await siblings();
    const outsider = await createAthlete();
    const before = await markers();

    expect((await open(assignmentId, guardian, outsider)).statusCode).toBe(404);
    expect((await open(assignmentId, coach, outsider)).statusCode).toBe(404);
    expect((await open(assignmentId, guardian, MISSING_ID)).statusCode).toBe(404);
    expect(await markers()).toEqual(before);
  });

  it('answers 400 for an athlete id that is not a UUID', async () => {
    const { guardian, assignmentId } = await siblings();
    expect((await open(assignmentId, guardian, 'abc')).statusCode).toBe(400);
  });
});

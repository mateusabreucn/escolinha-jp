import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { feedbackFixtures, type AthleteCaller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { athletesReachedBy } from './assignments.repository.js';

// DEV-181 (M5-D9 as amended): an assignment always reaches an athlete who already sent an answer
// to it, whatever happened to the membership afterwards. Every place that decides reach must
// agree: the athlete's week, the answer routes, the training read, the seen marker, the coach's
// screen, the week counts and `athletesReachedBy`. "Today" is 2026-12-01 (ISO week 2026-W49).

const NOW = new Date('2026-12-01T15:00:00Z');
const TODAY = '2026-12-01';
const WEEK = '2026-W49';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'answered-reach');
const { call, caller, athleteCaller, createGroup, addMember, createTraining, insertAssignment } = f;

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

const feedbackUrl = (assignmentId: string, athleteId: string) =>
  `/api/assignments/${assignmentId}/feedback/${athleteId}`;

/**
 * A group with a coach and two members, a training assigned to it today; `answerer` answers,
 * `silent` does not. Both join on `joinedAt`.
 */
async function groupScenario(joinedAt: string) {
  const coach = await caller(['coach']);
  const groupId = await createGroup(coach);
  const answerer = await athleteCaller();
  const silent = await athleteCaller();
  await addMember(groupId, answerer.athleteId, joinedAt);
  await addMember(groupId, silent.athleteId, joinedAt);
  const training = await createTraining(coach);
  const assignmentId = await insertAssignment(
    training.id,
    { groupId },
    { date: TODAY, createdBy: coach.userId },
  );
  const answer = await call('PUT', feedbackUrl(assignmentId, answerer.athleteId), answerer, {
    completed: true,
    rpe: 5,
  });
  expect(answer.statusCode).toBe(200);
  return { coach, groupId, answerer, silent, trainingId: training.id, assignmentId };
}

type Scenario = Awaited<ReturnType<typeof groupScenario>>;

async function leave(context: Scenario, athlete: AthleteCaller, leftAt?: string) {
  const response = await call(
    'POST',
    `/api/groups/${context.groupId}/members/${athlete.athleteId}/leave`,
    context.coach,
    leftAt === undefined ? {} : { leftAt },
  );
  expect(response.statusCode).toBe(200);
}

/** What every reach consumer says about `athlete` on the scenario's assignment. */
async function reachSeenBy(context: Scenario, athlete: AthleteCaller) {
  const { assignmentId, coach, trainingId } = context;
  const week = await call('GET', `/api/athletes/${athlete.athleteId}/week?week=${WEEK}`, athlete);
  expect(week.statusCode).toBe(200);
  const weekEntry = week
    .json<{ assignments: { id: string; feedback: unknown }[] }>()
    .assignments.find((entry) => entry.id === assignmentId);

  const replace = await call('PUT', feedbackUrl(assignmentId, athlete.athleteId), athlete, {
    completed: false,
  });
  const training = await call('GET', `/api/trainings/${trainingId}`, athlete);
  const seen = await call('POST', `/api/assignments/${assignmentId}/seen`, athlete, {});

  const detail = await call('GET', `/api/assignments/${assignmentId}`, coach);
  expect(detail.statusCode).toBe(200);
  const reachedRow = detail
    .json<{ reached: { athleteId: string; answered: boolean }[] }>()
    .reached.find((row) => row.athleteId === athlete.athleteId);

  const coachWeek = await call('GET', `/api/assignments/week?week=${WEEK}`, coach);
  expect(coachWeek.statusCode).toBe(200);
  const counts = coachWeek
    .json<{ assignments: { id: string; reachedCount: number; answeredCount: number }[] }>()
    .assignments.find((entry) => entry.id === assignmentId);

  const direct = await athletesReachedBy(db(), assignmentId, TODAY);

  return {
    inWeek: weekEntry !== undefined,
    weekHasAnswer: weekEntry !== undefined && weekEntry.feedback !== null,
    replaceStatus: replace.statusCode,
    trainingStatus: training.statusCode,
    seenStatus: seen.statusCode,
    onCoachScreen: reachedRow !== undefined,
    answeredOnCoachScreen: reachedRow?.answered ?? false,
    reachedCount: counts?.reachedCount,
    answeredCount: counts?.answeredCount,
    inReachedBy: direct.some((row) => row.athleteId === athlete.athleteId),
  };
}

const REACHED = {
  inWeek: true,
  weekHasAnswer: true,
  replaceStatus: 200,
  trainingStatus: 200,
  seenStatus: 204,
  onCoachScreen: true,
  answeredOnCoachScreen: true,
  inReachedBy: true,
};

const UNREACHED = {
  inWeek: false,
  weekHasAnswer: false,
  replaceStatus: 404,
  trainingStatus: 404,
  seenStatus: 404,
  onCoachScreen: false,
  answeredOnCoachScreen: false,
  inReachedBy: false,
};

describe('an athlete who answered and then left the group', () => {
  it('is still reached everywhere when removed today', async () => {
    const context = await groupScenario('2026-11-01');
    await leave(context, context.answerer);

    expect(await reachSeenBy(context, context.answerer)).toMatchObject({
      ...REACHED,
      reachedCount: 2,
      answeredCount: 1,
    });
  });

  it('is still reached everywhere when removed with a date before the training', async () => {
    const context = await groupScenario('2026-11-01');
    await leave(context, context.answerer, '2026-11-25');

    expect(await reachSeenBy(context, context.answerer)).toMatchObject({
      ...REACHED,
      reachedCount: 2,
      answeredCount: 1,
    });
  });

  it('is still reached everywhere when removed on the day they joined (stay deleted)', async () => {
    const context = await groupScenario(TODAY);
    await leave(context, context.answerer);

    expect(await reachSeenBy(context, context.answerer)).toMatchObject({
      ...REACHED,
      reachedCount: 2,
      answeredCount: 1,
    });
  });
});

describe('access stays as narrow as before', () => {
  it('drops an athlete who left without answering, everywhere at once', async () => {
    const context = await groupScenario('2026-11-01');
    await leave(context, context.silent);

    expect(await reachSeenBy(context, context.silent)).toMatchObject({
      ...UNREACHED,
      reachedCount: 1,
      answeredCount: 1,
    });
  });

  it('keeps an athlete who never was in the group out', async () => {
    const context = await groupScenario('2026-11-01');
    const outsider = await athleteCaller();

    expect(await reachSeenBy(context, outsider)).toMatchObject({
      ...UNREACHED,
      reachedCount: 2,
      answeredCount: 1,
    });
  });

  it('keeps the answer of someone who left away from other athletes and coaches', async () => {
    const context = await groupScenario('2026-11-01');
    await leave(context, context.answerer);
    const otherCoach = await caller(['coach']);
    const otherAthlete = await athleteCaller();
    const url = feedbackUrl(context.assignmentId, context.answerer.athleteId);

    const asOtherAthlete = await call('PUT', url, otherAthlete, { completed: true });
    const otherCoachDetail = await call(
      'GET',
      `/api/assignments/${context.assignmentId}`,
      otherCoach,
    );
    const otherCoachAnswers = await call(
      'GET',
      `/api/assignments/${context.assignmentId}/feedback`,
      otherCoach,
    );
    const otherCoachThread = await call('GET', `${url}/comments`, otherCoach);
    const otherAthleteWeek = await call(
      'GET',
      `/api/athletes/${context.answerer.athleteId}/week?week=${WEEK}`,
      otherAthlete,
    );

    expect(asOtherAthlete.statusCode).toBe(404);
    expect(otherCoachDetail.statusCode).toBe(404);
    expect(otherCoachAnswers.statusCode).toBe(404);
    expect(otherCoachThread.statusCode).toBe(404);
    expect(otherAthleteWeek.statusCode).toBe(404);
  });

  it('lets the athlete who left keep the comment thread under their answer', async () => {
    const context = await groupScenario('2026-11-01');
    await leave(context, context.answerer, '2026-11-25');
    const url = `${feedbackUrl(context.assignmentId, context.answerer.athleteId)}/comments`;

    const posted = await call('POST', url, context.answerer, { body: 'Ainda vejo meu treino' });
    const read = await call('GET', url, context.coach);

    expect(posted.statusCode).toBe(201);
    expect(read.statusCode).toBe(200);
  });
});

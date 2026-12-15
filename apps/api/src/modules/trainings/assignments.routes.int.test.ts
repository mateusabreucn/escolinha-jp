import type { StoredRole } from '@escolinha/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  auditLogs,
  coaches,
  groupCoaches,
  groupMembers,
  groups,
  locations,
  people,
  trainingAssignmentExclusions,
  trainingAssignments,
  trainingFeedbacks,
  trainings,
  trainingViews,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';

// Assignments and weeks (M5 spec §5, M5-D8, D9, D10, D18, D19, D20, D22). "Today" is 2026-12-01
// in Rio Verde, in ISO week 2026-W49 (30 November to 6 December).

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const NOW = new Date('2026-12-01T15:00:00Z');
const WEEK = '2026-W49';
const DATE = '2026-12-03';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

// Callers and fixtures

interface Caller {
  userId: string;
  personId: string;
  cookie: string;
  coachId: string | null;
}

let counter = 0;

async function caller(roles: StoredRole[] = []): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `atribuicoes-${counter++}@example.org`,
    password: PASSWORD,
    fullName: `Pessoa ${counter}`,
    roles,
    status: 'active',
  });
  const [coach] = await db()
    .select({ id: coaches.id })
    .from(coaches)
    .where(eq(coaches.userId, user.id));
  return { ...(await sessionFor(user.id)), personId: user.personId, coachId: coach?.id ?? null };
}

/** A fresh session: derived roles (and coached athletes) are read per request anyway. */
async function sessionFor(userId: string) {
  const session = await createSession(db(), userId, { ip: null, userAgent: null });
  return { userId, cookie: session.token };
}

type Status = 'active' | 'on_leave' | 'inactive';
let registration = 5000;

async function createAthlete(status: Status = 'active', personId?: string): Promise<string> {
  let ownerId = personId;
  if (ownerId === undefined) {
    const [person] = await db()
      .insert(people)
      .values({
        fullName: `Atleta ${registration}`,
        cpf: String(registration).padStart(11, '0'),
        rg: `RG${registration}`,
        birthDate: '2012-05-01',
        contactEmail: `atleta-${registration}@example.org`,
      })
      .returning({ id: people.id });
    ownerId = person!.id;
  }
  const [athlete] = await db()
    .insert(athletes)
    .values({
      personId: ownerId,
      registrationNumber: registration++,
      enrolledAt: '2026-02-01',
      status,
    })
    .returning({ id: athletes.id });
  return athlete!.id;
}

/** An athlete with their own login. */
async function athleteCaller(status: Status = 'active'): Promise<Caller & { athleteId: string }> {
  const who = await caller();
  return { ...who, athleteId: await createAthlete(status, who.personId) };
}

/** A guardian with a login, linked to the athlete. */
async function guardianOf(athleteId: string): Promise<Caller> {
  const who = await caller();
  await db()
    .insert(athleteGuardians)
    .values({ athleteId, guardianPersonId: who.personId, relationship: 'mother' });
  return who;
}

async function createGroup(options: { active?: boolean; coach?: Caller } = {}): Promise<string> {
  const [row] = await db()
    .insert(groups)
    .values({ name: `Grupo ${counter++}`, active: options.active ?? true })
    .returning({ id: groups.id });
  if (options.coach) await addCoach(row!.id, options.coach);
  return row!.id;
}

async function addCoach(groupId: string, coach: Caller, role: 'lead' | 'assistant' = 'lead') {
  await db().insert(groupCoaches).values({ groupId, coachId: coach.coachId!, role });
}

async function addMember(groupId: string, athleteId: string, joinedAt = '2026-11-01') {
  await db().insert(groupMembers).values({ groupId, athleteId, joinedAt });
}

async function createLocation(active = true): Promise<string> {
  const [row] = await db()
    .insert(locations)
    .values({ name: `Pista ${counter++}`, active })
    .returning({ id: locations.id });
  return row!.id;
}

const CONTENT = {
  mode: 'prescribed',
  blocks: [
    {
      kind: 'main',
      position: 1,
      items: [
        {
          position: 1,
          exercise: 'Tiros de 100 m',
          sets: 4,
          recordsResult: true,
          resultMeasurement: 'time',
        },
      ],
    },
  ],
} as const;

async function createTraining(owner: Caller, title = `Treino ${counter++}`): Promise<string> {
  const response = await call('POST', '/api/trainings', owner, { title, ...CONTENT });
  expect(response.statusCode).toBe(201);
  return response.json<{ id: string }>().id;
}

/** An assignment inserted directly, as another actor's earlier work. */
async function insertAssignment(
  trainingId: string,
  target: { groupId: string } | { athleteId: string },
  values: { date?: string; createdBy?: string } = {},
): Promise<string> {
  const [row] = await db()
    .insert(trainingAssignments)
    .values({
      trainingId,
      date: values.date ?? DATE,
      createdBy: values.createdBy ?? null,
      ...target,
    })
    .returning({ id: trainingAssignments.id });
  return row!.id;
}

/** A feedback row inserted directly: the answer DEV-162 will write. */
async function answer(assignmentId: string, athleteId: string, comment: string | null = null) {
  await db()
    .insert(trainingFeedbacks)
    .values({ assignmentId, athleteId, completed: true, rpe: 7, comment });
}

/** A group coached by a fresh coach, with one member, and a training assigned to it. */
async function scenario() {
  const coach = await caller(['coach']);
  const groupId = await createGroup({ coach });
  const member = await athleteCaller();
  await addMember(groupId, member.athleteId);
  const trainingId = await createTraining(coach);
  const assignmentId = await insertAssignment(trainingId, { groupId }, { createdBy: coach.userId });
  return { coach, groupId, member, trainingId, assignmentId };
}

function call(method: string, url: string, who: Caller | null, payload?: unknown) {
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers.origin = TEST_APP_URL;
  return app.inject({
    method: method as 'GET',
    url,
    headers,
    ...(who ? { cookies: { [COOKIE]: who.cookie } } : {}),
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

const errorCode = (response: { json: <T>() => T }) =>
  response.json<{ error: { code: string } }>().error.code;
const messageOf = (response: { json: <T>() => T }) =>
  response.json<{ error: { message: string } }>().error.message;

/** Every table an assignment write may touch, to prove a refusal changed nothing. */
async function state() {
  const [assignmentRows, exclusionRows, trainingRows, auditCount, viewRows] = await Promise.all([
    db().select().from(trainingAssignments).orderBy(asc(trainingAssignments.id)),
    db()
      .select()
      .from(trainingAssignmentExclusions)
      .orderBy(
        asc(trainingAssignmentExclusions.assignmentId),
        asc(trainingAssignmentExclusions.athleteId),
      ),
    db().select({ id: trainings.id }).from(trainings).orderBy(asc(trainings.id)),
    db()
      .select({ n: sql<number>`count(*)::int` })
      .from(auditLogs),
    db()
      .select()
      .from(trainingViews)
      .orderBy(asc(trainingViews.assignmentId), asc(trainingViews.userId)),
  ]);
  return { assignmentRows, exclusionRows, trainingRows, auditCount, viewRows };
}

async function auditOf(entity: string, entityId: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, entity), eq(auditLogs.entityId, entityId)))
    .orderBy(asc(auditLogs.id));
}

interface AssignmentJson {
  id: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  location: { id: string; name: string } | null;
  training: { id: string; title: string; mode: string };
  target:
    | { kind: 'group'; group: { id: string; name: string } }
    | { kind: 'athlete'; athlete: { id: string; fullName: string } };
  createdBy: string | null;
}

/** Fields of a person or athlete no assignment response may carry. */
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
    ['GET', `/api/trainings/${MISSING_ID}/assignments`],
    ['POST', `/api/trainings/${MISSING_ID}/assignments`],
    ['GET', `/api/assignments/${MISSING_ID}`],
    ['PATCH', `/api/assignments/${MISSING_ID}`],
    ['DELETE', `/api/assignments/${MISSING_ID}`],
    ['POST', `/api/assignments/${MISSING_ID}/exclusions`],
    ['DELETE', `/api/assignments/${MISSING_ID}/exclusions/${MISSING_ID}`],
    ['POST', `/api/assignments/${MISSING_ID}/customize`],
    ['POST', `/api/assignments/${MISSING_ID}/seen`],
    ['GET', '/api/assignments/week'],
    ['GET', `/api/athletes/${MISSING_ID}/week`],
  ])('%s %s answers 401 without a session', async (method, url) => {
    const before = await state();
    const response = await call(method, url, null, method === 'GET' ? undefined : {});
    expect(response.statusCode).toBe(401);
    expect(await state()).toEqual(before);
  });
});

describe('POST /trainings/:id/assignments', () => {
  it('lets a coach of the group assign any training to it, and audits it', async () => {
    const coach = await caller(['coach']);
    const groupId = await createGroup({ coach });
    const owner = await caller(['coach']);
    const trainingId = await createTraining(owner, 'Velocidade');
    const locationId = await createLocation();

    const response = await call('POST', `/api/trainings/${trainingId}/assignments`, coach, {
      groupId,
      date: DATE,
      startTime: '08:00',
      endTime: '09:30',
      locationId,
    });

    expect(response.statusCode).toBe(201);
    const body = response.json<AssignmentJson>();
    expect(body).toMatchObject({
      date: DATE,
      startTime: '08:00',
      endTime: '09:30',
      location: { id: locationId },
      training: { id: trainingId, title: 'Velocidade', mode: 'prescribed' },
      target: { kind: 'group', group: { id: groupId } },
      createdBy: coach.userId,
    });
    const audit = await auditOf('assignment', body.id);
    expect(audit.map((entry) => entry.action)).toEqual(['assignment.create']);
    expect(audit[0]?.actorUserId).toBe(coach.userId);
    expect(audit[0]?.changes).toMatchObject({
      trainingId: { after: trainingId },
      groupId: { after: groupId },
      date: { after: DATE },
    });
  });

  it('lets any coach give one athlete an individual training (on leave counts as active)', async () => {
    const coach = await caller(['coach']);
    const trainingId = await createTraining(coach);
    const athleteId = await createAthlete('on_leave');

    const response = await call('POST', `/api/trainings/${trainingId}/assignments`, coach, {
      athleteId,
      date: '2026-11-20',
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      date: '2026-11-20',
      startTime: null,
      endTime: null,
      location: null,
      target: { kind: 'athlete', athlete: { id: athleteId } },
    });
    expectNoForbiddenKeys(response.json());
  });

  it('lets management without the coach role assign to any group', async () => {
    const owner = await caller(['coach']);
    const trainingId = await createTraining(owner);
    const groupId = await createGroup({ coach: await caller(['coach']) });
    const response = await call(
      'POST',
      `/api/trainings/${trainingId}/assignments`,
      await caller(['management']),
      { groupId, date: DATE },
    );
    expect(response.statusCode).toBe(201);
  });

  it('answers 403 to a coach of another group, with nothing written', async () => {
    const owner = await caller(['coach']);
    const trainingId = await createTraining(owner);
    // The training's owner does not coach this group: owning the training gives nothing.
    const groupId = await createGroup({ coach: await caller(['coach']) });
    await createGroup({ coach: owner });
    const before = await state();

    const response = await call('POST', `/api/trainings/${trainingId}/assignments`, owner, {
      groupId,
      date: DATE,
    });

    expect(response.statusCode).toBe(403);
    expect(await state()).toEqual(before);
  });

  it('answers 404 to an athlete, with nothing written', async () => {
    const owner = await caller(['coach']);
    const trainingId = await createTraining(owner);
    const athlete = await athleteCaller();
    const before = await state();
    const response = await call('POST', `/api/trainings/${trainingId}/assignments`, athlete, {
      athleteId: athlete.athleteId,
      date: DATE,
    });
    expect(response.statusCode).toBe(404);
    expect(await state()).toEqual(before);
  });

  it('answers 409 group_inactive for a deactivated group', async () => {
    const coach = await caller(['coach']);
    const groupId = await createGroup({ coach, active: false });
    const trainingId = await createTraining(coach);
    const before = await state();
    const response = await call('POST', `/api/trainings/${trainingId}/assignments`, coach, {
      groupId,
      date: DATE,
    });
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('group_inactive');
    expect(await state()).toEqual(before);
  });

  it('answers 409 athlete_inactive for an inactive athlete', async () => {
    const coach = await caller(['coach']);
    const trainingId = await createTraining(coach);
    const athleteId = await createAthlete('inactive');
    const before = await state();
    const response = await call('POST', `/api/trainings/${trainingId}/assignments`, coach, {
      athleteId,
      date: DATE,
    });
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('athlete_inactive');
    expect(await state()).toEqual(before);
  });

  it.each([
    ['an unknown training', 'training'],
    ['an unknown group', 'group'],
    ['an unknown athlete', 'athlete'],
  ])('answers 404 for %s', async (_name, missing) => {
    const coach = await caller(['coach']);
    const trainingId = missing === 'training' ? MISSING_ID : await createTraining(coach);
    const target =
      missing === 'athlete'
        ? { athleteId: MISSING_ID }
        : { groupId: missing === 'group' ? MISSING_ID : await createGroup({ coach }) };
    const response = await call('POST', `/api/trainings/${trainingId}/assignments`, coach, {
      ...target,
      date: DATE,
    });
    expect(response.statusCode).toBe(404);
  });

  it('answers 400 invalid_location for an inactive location', async () => {
    const coach = await caller(['coach']);
    const groupId = await createGroup({ coach });
    const trainingId = await createTraining(coach);
    const before = await state();
    const response = await call('POST', `/api/trainings/${trainingId}/assignments`, coach, {
      groupId,
      date: DATE,
      locationId: await createLocation(false),
    });
    expect(response.statusCode).toBe(400);
    expect(errorCode(response)).toBe('invalid_location');
    expect(await state()).toEqual(before);
  });

  it.each([
    ['both targets', { groupId: MISSING_ID, athleteId: MISSING_ID, date: DATE }],
    ['no target', { date: DATE }],
    ['no date', { groupId: MISSING_ID }],
    ['a bad date', { groupId: MISSING_ID, date: '2026-13-01' }],
    ['a bad time', { groupId: MISSING_ID, date: DATE, startTime: '25:00' }],
    [
      'an end before the start',
      { groupId: MISSING_ID, date: DATE, startTime: '10:00', endTime: '09:00' },
    ],
    [
      'an end equal to the start',
      { groupId: MISSING_ID, date: DATE, startTime: '10:00', endTime: '10:00' },
    ],
  ])('answers 400 for %s', async (_name, body) => {
    const coach = await caller(['coach']);
    const trainingId = await createTraining(coach);
    const response = await call('POST', `/api/trainings/${trainingId}/assignments`, coach, body);
    expect(response.statusCode).toBe(400);
  });
});

describe('GET /trainings/:id/assignments', () => {
  it('lists the assignments the caller manages; management sees all', async () => {
    const { coach, trainingId, assignmentId } = await scenario();
    const other = await insertAssignment(trainingId, {
      groupId: await createGroup({ coach: await caller(['coach']) }),
    });
    const mine = await call('GET', `/api/trainings/${trainingId}/assignments`, coach);
    expect(mine.statusCode).toBe(200);
    expect(mine.json<AssignmentJson[]>().map((row) => row.id)).toEqual([assignmentId]);

    const all = await call(
      'GET',
      `/api/trainings/${trainingId}/assignments`,
      await caller(['management']),
    );
    expect(
      all
        .json<AssignmentJson[]>()
        .map((row) => row.id)
        .sort(),
    ).toEqual([assignmentId, other].sort());
  });

  it('answers 404 to an athlete the training does not reach', async () => {
    const { trainingId } = await scenario();
    const response = await call(
      'GET',
      `/api/trainings/${trainingId}/assignments`,
      await athleteCaller(),
    );
    expect(response.statusCode).toBe(404);
  });
});

describe('GET /assignments/:id', () => {
  it('shows the managers the reached athletes, who answered, and the exclusions', async () => {
    const { coach, groupId, member, assignmentId } = await scenario();
    const second = await createAthlete();
    const excluded = await createAthlete();
    await addMember(groupId, second);
    await addMember(groupId, excluded);
    await db()
      .insert(trainingAssignmentExclusions)
      .values({ assignmentId, athleteId: excluded, reason: 'Viagem' });
    await answer(assignmentId, member.athleteId, 'Dor no joelho');

    const response = await call('GET', `/api/assignments/${assignmentId}`, coach);

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      reached: { athleteId: string; answered: boolean }[];
      exclusions: { athleteId: string; reason: string | null }[];
    }>();
    expect(body.reached).toHaveLength(2);
    expect(body.reached).toContainEqual(
      expect.objectContaining({ athleteId: member.athleteId, answered: true }),
    );
    expect(body.reached).toContainEqual(
      expect.objectContaining({ athleteId: second, answered: false }),
    );
    expect(body.exclusions.map(({ athleteId, reason }) => ({ athleteId, reason }))).toEqual([
      { athleteId: excluded, reason: 'Viagem' },
    ]);
    for (const row of body.reached) {
      expect(Object.keys(row).sort()).toEqual(['answered', 'athleteId', 'fullName', 'status']);
    }
    expectNoForbiddenKeys(body);
    // The answer's health-adjacent text is not part of this view.
    expect(JSON.stringify(body)).not.toContain('Dor no joelho');
  });

  // DEV-181: the panel needs to know whether anyone answered, to offer edit and delete.
  it('says hasFeedback: false while nobody answered, true once someone did', async () => {
    const { coach, member, assignmentId } = await scenario();
    const detail = () => call('GET', `/api/assignments/${assignmentId}`, coach);

    expect((await detail()).json<{ hasFeedback: boolean }>().hasFeedback).toBe(false);
    await answer(assignmentId, member.athleteId);
    expect((await detail()).json<{ hasFeedback: boolean }>().hasFeedback).toBe(true);
  });

  it('counts in hasFeedback the answer of an athlete who left the group', async () => {
    const { coach, groupId, member, assignmentId } = await scenario();
    await answer(assignmentId, member.athleteId);
    const left = await call(
      'POST',
      `/api/groups/${groupId}/members/${member.athleteId}/leave`,
      coach,
      {},
    );
    expect(left.statusCode).toBe(200);

    const body = (await call('GET', `/api/assignments/${assignmentId}`, coach)).json<{
      hasFeedback: boolean;
      reached: { athleteId: string; answered: boolean }[];
    }>();

    expect(body.hasFeedback).toBe(true);
    expect(body.reached).toEqual([
      expect.objectContaining({ athleteId: member.athleteId, answered: true }),
    ]);
  });

  it('counts in hasFeedback an answer of an athlete the assignment does not reach', async () => {
    const { coach, member, assignmentId } = await scenario();
    // An answer next to an exclusion: only a race can leave both; the exclusion hides the
    // athlete, but the answer still counts.
    await answer(assignmentId, member.athleteId);
    await db()
      .insert(trainingAssignmentExclusions)
      .values({ assignmentId, athleteId: member.athleteId, reason: null });

    const body = (await call('GET', `/api/assignments/${assignmentId}`, coach)).json<{
      hasFeedback: boolean;
      reached: unknown[];
    }>();

    expect(body.reached).toEqual([]);
    expect(body.hasFeedback).toBe(true);
  });

  it('answers 404 to a coach of another group and to the reached athlete', async () => {
    const { assignmentId, member } = await scenario();
    for (const who of [await caller(['coach']), member]) {
      const response = await call('GET', `/api/assignments/${assignmentId}`, who);
      expect(response.statusCode).toBe(404);
    }
  });

  it('lets the creator of an individual assignment read it, and no other coach', async () => {
    const creator = await caller(['coach']);
    const trainingId = await createTraining(creator);
    const athleteId = await createAthlete();
    const created = await call('POST', `/api/trainings/${trainingId}/assignments`, creator, {
      athleteId,
      date: DATE,
    });
    const { id } = created.json<AssignmentJson>();
    expect((await call('GET', `/api/assignments/${id}`, creator)).statusCode).toBe(200);
    expect((await call('GET', `/api/assignments/${id}`, await caller(['coach']))).statusCode).toBe(
      404,
    );
  });

  it('answers 400 for an id that is not a UUID', async () => {
    const response = await call('GET', '/api/assignments/abc', await caller(['management']));
    expect(response.statusCode).toBe(400);
  });
});

describe('PATCH /assignments/:id', () => {
  it('lets a manager change the date, times and location, and audits it', async () => {
    const { coach, assignmentId } = await scenario();
    const locationId = await createLocation();
    const response = await call('PATCH', `/api/assignments/${assignmentId}`, coach, {
      date: '2026-12-04',
      startTime: '07:00',
      endTime: '08:00',
      locationId,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      date: '2026-12-04',
      startTime: '07:00',
      endTime: '08:00',
      location: { id: locationId },
    });
    const audit = await auditOf('assignment', assignmentId);
    expect(audit.at(-1)).toMatchObject({
      action: 'assignment.update',
      changes: {
        date: { before: DATE, after: '2026-12-04' },
        locationId: { before: null, after: locationId },
      },
    });
  });

  it('answers 400 when the end would fall before the stored start', async () => {
    const { coach, assignmentId } = await scenario();
    expect(
      (await call('PATCH', `/api/assignments/${assignmentId}`, coach, { startTime: '10:00' }))
        .statusCode,
    ).toBe(200);
    const before = await state();
    const response = await call('PATCH', `/api/assignments/${assignmentId}`, coach, {
      endTime: '09:00',
    });
    expect(response.statusCode).toBe(400);
    expect(await state()).toEqual(before);
  });

  it('answers 409 assignment_has_feedback once answered, with nothing changed', async () => {
    const { coach, member, assignmentId } = await scenario();
    await answer(assignmentId, member.athleteId);
    const before = await state();
    const response = await call('PATCH', `/api/assignments/${assignmentId}`, coach, {
      date: '2026-12-05',
    });
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('assignment_has_feedback');
    // pt-BR says "treino agendado", never "atribuição" (DEV-181).
    expect(messageOf(response)).toBe(
      'Este treino agendado já tem respostas de atletas e não pode mais ser alterado.',
    );
    expect(await state()).toEqual(before);
  });

  it('answers 404 to a coach of another group, with nothing changed', async () => {
    const { assignmentId } = await scenario();
    const before = await state();
    const response = await call(
      'PATCH',
      `/api/assignments/${assignmentId}`,
      await caller(['coach']),
      {
        date: '2026-12-05',
      },
    );
    expect(response.statusCode).toBe(404);
    expect(await state()).toEqual(before);
  });

  it('lets the creator and management manage an individual assignment, not an unrelated coach', async () => {
    const creator = await caller(['coach']);
    const trainingId = await createTraining(creator);
    const assignmentId = await insertAssignment(
      trainingId,
      { athleteId: await createAthlete() },
      { createdBy: creator.userId },
    );
    const before = await state();
    const denied = await call(
      'PATCH',
      `/api/assignments/${assignmentId}`,
      await caller(['coach']),
      {
        date: '2026-12-05',
      },
    );
    expect(denied.statusCode).toBe(404);
    expect(await state()).toEqual(before);
    for (const who of [creator, await caller(['management'])]) {
      const response = await call('PATCH', `/api/assignments/${assignmentId}`, who, {
        date: '2026-12-05',
      });
      expect(response.statusCode).toBe(200);
    }
  });
});

describe('DELETE /assignments/:id', () => {
  it('lets a manager delete it with its exclusions and seen markers, and audits it', async () => {
    const { coach, groupId, member, assignmentId } = await scenario();
    const excluded = await createAthlete();
    await addMember(groupId, excluded);
    await db().insert(trainingAssignmentExclusions).values({ assignmentId, athleteId: excluded });
    await db()
      .insert(trainingViews)
      .values({ userId: member.userId, assignmentId, athleteId: member.athleteId });

    const response = await call('DELETE', `/api/assignments/${assignmentId}`, coach);

    expect(response.statusCode).toBe(204);
    const after = await state();
    expect(after.assignmentRows.find((row) => row.id === assignmentId)).toBeUndefined();
    expect(after.exclusionRows.find((row) => row.assignmentId === assignmentId)).toBeUndefined();
    expect(after.viewRows.find((row) => row.assignmentId === assignmentId)).toBeUndefined();
    const audit = await auditOf('assignment', assignmentId);
    expect(audit.at(-1)).toMatchObject({
      action: 'assignment.delete',
      actorUserId: coach.userId,
      changes: { groupId: { before: groupId, after: null }, date: { before: DATE, after: null } },
    });
  });

  it('answers 409 assignment_has_feedback once answered, with nothing deleted', async () => {
    const { coach, member, assignmentId } = await scenario();
    await answer(assignmentId, member.athleteId);
    const before = await state();
    const response = await call('DELETE', `/api/assignments/${assignmentId}`, coach);
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('assignment_has_feedback');
    expect(await state()).toEqual(before);
  });

  it('answers 404 to a coach of another group and to an athlete, with nothing deleted', async () => {
    const { assignmentId, member } = await scenario();
    const before = await state();
    for (const who of [await caller(['coach']), member]) {
      expect((await call('DELETE', `/api/assignments/${assignmentId}`, who)).statusCode).toBe(404);
    }
    expect(await state()).toEqual(before);
  });
});

describe('POST /assignments/:id/exclusions and DELETE …/exclusions/:athleteId', () => {
  it('excludes a reached athlete, who then is not reached, and restores them; both audited', async () => {
    const { coach, member, assignmentId } = await scenario();

    const excluded = await call('POST', `/api/assignments/${assignmentId}/exclusions`, coach, {
      athleteId: member.athleteId,
      reason: 'Lesionado no joelho',
    });
    expect(excluded.statusCode).toBe(204);
    const detail = await call('GET', `/api/assignments/${assignmentId}`, coach);
    expect(detail.json<{ reached: unknown[] }>().reached).toEqual([]);
    const week = await call('GET', `/api/athletes/${member.athleteId}/week?week=${WEEK}`, member);
    expect(week.json<{ assignments: unknown[] }>().assignments).toEqual([]);

    const restored = await call(
      'DELETE',
      `/api/assignments/${assignmentId}/exclusions/${member.athleteId}`,
      coach,
    );
    expect(restored.statusCode).toBe(204);
    const again = await call('GET', `/api/assignments/${assignmentId}`, coach);
    expect(
      again.json<{ reached: { athleteId: string }[] }>().reached.map((row) => row.athleteId),
    ).toEqual([member.athleteId]);

    const audit = await auditOf('assignment', assignmentId);
    expect(audit.map((entry) => entry.action)).toEqual([
      'assignment.exclude',
      'assignment.restore',
    ]);
    expect(audit[0]?.changes).toMatchObject({ athleteId: { after: member.athleteId } });
    // The reason is free text a coach may fill with health details: recorded without its value.
    expect(JSON.stringify(audit)).not.toContain('joelho');
  });

  it('answers 409 athlete_not_reached for an athlete outside the group', async () => {
    const { coach, assignmentId } = await scenario();
    const before = await state();
    const response = await call('POST', `/api/assignments/${assignmentId}/exclusions`, coach, {
      athleteId: await createAthlete(),
    });
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('athlete_not_reached');
    expect(await state()).toEqual(before);
  });

  it('answers 409 assignment_has_feedback for an athlete who already answered', async () => {
    const { coach, member, assignmentId } = await scenario();
    await answer(assignmentId, member.athleteId);
    const before = await state();
    const response = await call('POST', `/api/assignments/${assignmentId}/exclusions`, coach, {
      athleteId: member.athleteId,
    });
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('assignment_has_feedback');
    expect(await state()).toEqual(before);
  });

  it('answers 409 not_a_group_assignment on an individual assignment', async () => {
    const creator = await caller(['coach']);
    const athleteId = await createAthlete();
    const assignmentId = await insertAssignment(
      await createTraining(creator),
      { athleteId },
      { createdBy: creator.userId },
    );
    const before = await state();
    const response = await call('POST', `/api/assignments/${assignmentId}/exclusions`, creator, {
      athleteId,
    });
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('not_a_group_assignment');
    expect(messageOf(response)).toBe(
      'Só é possível excluir ou personalizar atletas de um treino agendado para um grupo.',
    );
    expect(await state()).toEqual(before);
  });

  it('answers 404 to a coach of another group on both, with nothing changed', async () => {
    const { member, assignmentId } = await scenario();
    const outsider = await caller(['coach']);
    const before = await state();
    const exclude = await call('POST', `/api/assignments/${assignmentId}/exclusions`, outsider, {
      athleteId: member.athleteId,
    });
    expect(exclude.statusCode).toBe(404);
    expect(await state()).toEqual(before);
  });

  it('answers 404 to a non-manager restoring, and exclusion_not_found when nothing to restore', async () => {
    const { coach, member, assignmentId } = await scenario();
    await db()
      .insert(trainingAssignmentExclusions)
      .values({ assignmentId, athleteId: member.athleteId });
    const before = await state();
    const denied = await call(
      'DELETE',
      `/api/assignments/${assignmentId}/exclusions/${member.athleteId}`,
      await caller(['coach']),
    );
    expect(denied.statusCode).toBe(404);
    expect(await state()).toEqual(before);
    const missing = await call(
      'DELETE',
      `/api/assignments/${assignmentId}/exclusions/${await createAthlete()}`,
      coach,
    );
    expect(missing.statusCode).toBe(404);
    expect(errorCode(missing)).toBe('exclusion_not_found');
    expect(messageOf(missing)).toBe('Este atleta não está excluído deste treino agendado.');
    const unknown = await call('GET', `/api/assignments/${MISSING_ID}`, coach);
    expect(errorCode(unknown)).toBe('assignment_not_found');
    expect(messageOf(unknown)).toBe('Treino agendado não encontrado.');
  });

  it('answers 400 for a body without an athlete', async () => {
    const { coach, assignmentId } = await scenario();
    const response = await call('POST', `/api/assignments/${assignmentId}/exclusions`, coach, {});
    expect(response.statusCode).toBe(400);
  });
});

describe('POST /assignments/:id/customize', () => {
  it('copies the training for the coach, assigns it to the athlete and excludes them', async () => {
    const { coach, member, trainingId, assignmentId } = await scenario();
    const locationId = await createLocation();
    await db()
      .update(trainingAssignments)
      .set({ startTime: '08:00', endTime: '09:00', locationId })
      .where(eq(trainingAssignments.id, assignmentId));

    const response = await call('POST', `/api/assignments/${assignmentId}/customize`, coach, {
      athleteId: member.athleteId,
    });

    expect(response.statusCode).toBe(201);
    const result = response.json<{ trainingId: string; assignmentId: string }>();
    const [copy] = await db().select().from(trainings).where(eq(trainings.id, result.trainingId));
    expect(copy).toMatchObject({ coachId: coach.coachId, sourceTrainingId: trainingId });
    const [individual] = await db()
      .select()
      .from(trainingAssignments)
      .where(eq(trainingAssignments.id, result.assignmentId));
    expect(individual).toMatchObject({
      trainingId: result.trainingId,
      athleteId: member.athleteId,
      groupId: null,
      date: DATE,
      startTime: '08:00:00',
      endTime: '09:00:00',
      locationId,
      createdBy: coach.userId,
    });
    const exclusions = await db()
      .select()
      .from(trainingAssignmentExclusions)
      .where(eq(trainingAssignmentExclusions.assignmentId, assignmentId));
    expect(exclusions).toEqual([
      { assignmentId, athleteId: member.athleteId, reason: 'customized' },
    ]);

    expect((await auditOf('training', result.trainingId)).map((entry) => entry.action)).toEqual([
      'training.duplicate',
    ]);
    expect((await auditOf('assignment', result.assignmentId)).map((entry) => entry.action)).toEqual(
      ['assignment.create'],
    );
    expect((await auditOf('assignment', assignmentId)).map((entry) => entry.action)).toEqual([
      'assignment.exclude',
    ]);

    // The athlete's week now holds the copy, not the group's training.
    const week = await call('GET', `/api/athletes/${member.athleteId}/week?week=${WEEK}`, member);
    expect(week.json<{ assignments: { id: string }[] }>().assignments.map((row) => row.id)).toEqual(
      [result.assignmentId],
    );
  });

  it('answers 403 to management without the coach role, with nothing written', async () => {
    const { member, assignmentId } = await scenario();
    const before = await state();
    const response = await call(
      'POST',
      `/api/assignments/${assignmentId}/customize`,
      await caller(['management']),
      { athleteId: member.athleteId },
    );
    expect(response.statusCode).toBe(403);
    expect(await state()).toEqual(before);
  });

  it('answers 404 to a coach of another group, with nothing written', async () => {
    const { member, assignmentId } = await scenario();
    const before = await state();
    const response = await call(
      'POST',
      `/api/assignments/${assignmentId}/customize`,
      await caller(['coach']),
      { athleteId: member.athleteId },
    );
    expect(response.statusCode).toBe(404);
    expect(await state()).toEqual(before);
  });

  it('answers 409 athlete_not_reached and assignment_has_feedback, with nothing written', async () => {
    const { coach, member, assignmentId } = await scenario();
    let before = await state();
    const outside = await call('POST', `/api/assignments/${assignmentId}/customize`, coach, {
      athleteId: await createAthlete(),
    });
    expect(outside.statusCode).toBe(409);
    expect(errorCode(outside)).toBe('athlete_not_reached');
    expect(await state()).toEqual(before);

    await answer(assignmentId, member.athleteId);
    before = await state();
    const answered = await call('POST', `/api/assignments/${assignmentId}/customize`, coach, {
      athleteId: member.athleteId,
    });
    expect(answered.statusCode).toBe(409);
    expect(errorCode(answered)).toBe('assignment_has_feedback');
    expect(await state()).toEqual(before);
  });

  // DEV-181: restoring an athlete excluded by "Personalizar" while the copy is still scheduled
  // for them would give them the group training and the copy on the same day.
  describe('restoring a customized athlete', () => {
    const CUSTOMIZED_MESSAGE =
      'Este atleta tem um treino personalizado neste dia. Exclua o treino personalizado antes de devolvê-lo ao treino do grupo.';

    async function customized() {
      const context = await scenario();
      const response = await call(
        'POST',
        `/api/assignments/${context.assignmentId}/customize`,
        context.coach,
        { athleteId: context.member.athleteId },
      );
      expect(response.statusCode).toBe(201);
      const copy = response.json<{ trainingId: string; assignmentId: string }>();
      const restore = () =>
        call(
          'DELETE',
          `/api/assignments/${context.assignmentId}/exclusions/${context.member.athleteId}`,
          context.coach,
        );
      return { ...context, copy, restore };
    }

    it('answers 409 customized_training_exists while the copy is scheduled that day, changing nothing', async () => {
      const { restore } = await customized();
      const before = await state();

      const response = await restore();

      expect(response.statusCode).toBe(409);
      expect(errorCode(response)).toBe('customized_training_exists');
      expect(response.json<{ error: { message: string } }>().error.message).toBe(
        CUSTOMIZED_MESSAGE,
      );
      expect(await state()).toEqual(before);
    });

    it('restores once the personalized training was deleted', async () => {
      const { coach, copy, restore } = await customized();
      const deleted = await call('DELETE', `/api/assignments/${copy.assignmentId}`, coach);
      expect(deleted.statusCode).toBe(204);

      expect((await restore()).statusCode).toBe(204);
    });

    it('restores while only another athlete still has a personalized copy that day', async () => {
      const { coach, groupId, assignmentId, copy, restore } = await customized();
      const teammate = await athleteCaller();
      await addMember(groupId, teammate.athleteId);
      const other = await call('POST', `/api/assignments/${assignmentId}/customize`, coach, {
        athleteId: teammate.athleteId,
      });
      expect(other.statusCode).toBe(201);
      const deleted = await call('DELETE', `/api/assignments/${copy.assignmentId}`, coach);
      expect(deleted.statusCode).toBe(204);

      expect((await restore()).statusCode).toBe(204);
    });

    it('restores once the copy is deleted, even with another individual training that day', async () => {
      const { coach, member, copy, restore } = await customized();
      const deleted = await call('DELETE', `/api/assignments/${copy.assignmentId}`, coach);
      expect(deleted.statusCode).toBe(204);
      // Group in the morning, individual in the afternoon: unrelated to the personalized copy.
      await insertAssignment(await createTraining(coach), { athleteId: member.athleteId });

      expect((await restore()).statusCode).toBe(204);
    });

    it('restores a manual exclusion even with a copy of the training scheduled that day', async () => {
      const { coach, member, trainingId, assignmentId } = await scenario();
      const exclusions = `/api/assignments/${assignmentId}/exclusions`;
      const excluded = await call('POST', exclusions, coach, {
        athleteId: member.athleteId,
        reason: 'Viagem',
      });
      expect(excluded.statusCode).toBe(204);
      const duplicated = await call('POST', `/api/trainings/${trainingId}/duplicate`, coach);
      expect(duplicated.statusCode).toBe(201);
      await insertAssignment(duplicated.json<{ id: string }>().id, { athleteId: member.athleteId });

      const response = await call('DELETE', `${exclusions}/${member.athleteId}`, coach);

      expect(response.statusCode).toBe(204);
    });

    it('restores when the personalized training was moved to another day', async () => {
      const { coach, copy, restore } = await customized();
      const moved = await call('PATCH', `/api/assignments/${copy.assignmentId}`, coach, {
        date: '2026-12-04',
      });
      expect(moved.statusCode).toBe(200);

      expect((await restore()).statusCode).toBe(204);
    });
  });

  it('rolls back the copy and the new assignment when the exclusion fails', async () => {
    const { coach, member, assignmentId } = await scenario();
    // Make the last step fail, as a concurrent write or a broken constraint would.
    await db().execute(
      sql.raw(`
        create or replace function test_refuse_exclusion() returns trigger as $$
        begin raise exception 'exclusion refused by the test'; end $$ language plpgsql;
        create trigger test_refuse_exclusion before insert on training_assignment_exclusions
        for each row when (new.athlete_id = '${member.athleteId}')
        execute function test_refuse_exclusion();
      `),
    );
    try {
      const before = await state();
      const response = await call('POST', `/api/assignments/${assignmentId}/customize`, coach, {
        athleteId: member.athleteId,
      });
      expect(response.statusCode).toBe(500);
      expect(await state()).toEqual(before);
    } finally {
      await db().execute(
        sql.raw('drop trigger test_refuse_exclusion on training_assignment_exclusions'),
      );
    }
  });
});

describe('GET /assignments/week', () => {
  it('shows a coach the assignments they manage in the week, by date', async () => {
    const { coach, groupId, trainingId, assignmentId } = await scenario();
    const individual = await insertAssignment(
      trainingId,
      { athleteId: await createAthlete() },
      { date: '2026-11-30', createdBy: coach.userId },
    );
    // Another coach's group, the next week, and someone else's individual assignment.
    await insertAssignment(trainingId, {
      groupId: await createGroup({ coach: await caller(['coach']) }),
    });
    await insertAssignment(trainingId, { groupId }, { date: '2026-12-07' });
    await insertAssignment(trainingId, { athleteId: await createAthlete() }, { date: DATE });

    const response = await call('GET', `/api/assignments/week?week=${WEEK}`, coach);

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      week: string;
      start: string;
      end: string;
      assignments: (AssignmentJson & { reachedCount: number; answeredCount: number })[];
    }>();
    expect(body).toMatchObject({ week: WEEK, start: '2026-11-30', end: '2026-12-06' });
    expect(body.assignments.map((row) => row.id)).toEqual([individual, assignmentId]);
    expect(body.assignments[1]).toMatchObject({ reachedCount: 1, answeredCount: 0 });
  });

  it('defaults to the current week and filters by group', async () => {
    const { coach, assignmentId, trainingId } = await scenario();
    const otherGroup = await createGroup({ coach });
    const other = await insertAssignment(trainingId, { groupId: otherGroup });
    const all = await call('GET', '/api/assignments/week', coach);
    expect(all.json<{ week: string; assignments: { id: string }[] }>()).toMatchObject({
      week: WEEK,
    });
    expect(
      all
        .json<{ assignments: { id: string }[] }>()
        .assignments.map((row) => row.id)
        .sort(),
    ).toEqual([assignmentId, other].sort());
    const filtered = await call('GET', `/api/assignments/week?groupId=${otherGroup}`, coach);
    expect(
      filtered.json<{ assignments: { id: string }[] }>().assignments.map((row) => row.id),
    ).toEqual([other]);
  });

  it('shows management every assignment of the week', async () => {
    const { assignmentId } = await scenario();
    const response = await call(
      'GET',
      `/api/assignments/week?week=${WEEK}`,
      await caller(['management']),
    );
    expect(response.statusCode).toBe(200);
    expect(
      response.json<{ assignments: { id: string }[] }>().assignments.map((row) => row.id),
    ).toContain(assignmentId);
  });

  it('answers 403 to an athlete', async () => {
    const response = await call('GET', '/api/assignments/week', await athleteCaller());
    expect(response.statusCode).toBe(403);
  });

  it.each(['2027-W53', '2026-49', 'abc'])('answers 400 for week %s', async (week) => {
    const response = await call(
      'GET',
      `/api/assignments/week?week=${week}`,
      await caller(['coach']),
    );
    expect(response.statusCode).toBe(400);
  });
});

interface AthleteWeekJson {
  athleteId: string;
  week: string;
  assignments: {
    id: string;
    date: string;
    seen: boolean;
    training: { id: string; blocks: { items: { exercise: string }[] }[] };
    feedback: { completed: boolean; rpe: number | null; comment: string | null } | null;
  }[];
}

describe('GET /athletes/:id/week', () => {
  it('shows the athlete their assignments with the content, their answer and the seen flag', async () => {
    const { member, assignmentId, trainingId, coach } = await scenario();
    const individual = await insertAssignment(
      trainingId,
      { athleteId: member.athleteId },
      { date: '2026-11-30', createdBy: coach.userId },
    );
    await insertAssignment(trainingId, { athleteId: member.athleteId }, { date: '2026-12-08' });
    await answer(assignmentId, member.athleteId, 'Cansei no fim');

    const before = await call('GET', `/api/athletes/${member.athleteId}/week?week=${WEEK}`, member);
    expect(before.statusCode).toBe(200);
    const body = before.json<AthleteWeekJson>();
    expect(body).toMatchObject({ athleteId: member.athleteId, week: WEEK });
    expect(body.assignments.map((row) => row.id)).toEqual([individual, assignmentId]);
    expect(body.assignments[1]).toMatchObject({
      seen: false,
      training: { id: trainingId, blocks: [{ items: [{ exercise: 'Tiros de 100 m' }] }] },
      feedback: { completed: true, rpe: 7, comment: 'Cansei no fim' },
    });
    expect(body.assignments[0]?.feedback).toBeNull();
    expectNoForbiddenKeys(body);

    expect((await call('POST', `/api/assignments/${assignmentId}/seen`, member)).statusCode).toBe(
      204,
    );
    const after = await call('GET', `/api/athletes/${member.athleteId}/week?week=${WEEK}`, member);
    expect(after.json<AthleteWeekJson>().assignments[1]?.seen).toBe(true);
  });

  it('lets linked guardians, the group coach and management read it', async () => {
    const { member, coach } = await scenario();
    for (const who of [await guardianOf(member.athleteId), coach, await caller(['management'])]) {
      const response = await call(
        'GET',
        `/api/athletes/${member.athleteId}/week?week=${WEEK}`,
        who,
      );
      expect(response.statusCode).toBe(200);
      expect(response.json<AthleteWeekJson>().assignments).toHaveLength(1);
    }
  });

  // DEV-184 (amends M5-D8): coaching the athlete is enough for their individual trainings.
  it("shows a coach of the athlete the answer to another coach's individual training", async () => {
    const { member, coach, trainingId } = await scenario();
    const otherCoach = await caller(['coach']);
    const individual = await insertAssignment(
      trainingId,
      { athleteId: member.athleteId },
      { createdBy: otherCoach.userId },
    );
    await answer(individual, member.athleteId, 'Senti a coxa');
    const response = await call(
      'GET',
      `/api/athletes/${member.athleteId}/week?week=${WEEK}`,
      coach,
    );
    expect(response.statusCode).toBe(200);
    const row = response.json<AthleteWeekJson>().assignments.find((item) => item.id === individual);
    expect(row?.feedback).toMatchObject({ comment: 'Senti a coxa' });
  });

  it('hides the answer to a group assignment of a group the coach does not coach', async () => {
    const { member, coach, trainingId } = await scenario();
    const otherGroup = await createGroup({ coach: await caller(['coach']) });
    await addMember(otherGroup, member.athleteId);
    const ofOtherGroup = await insertAssignment(trainingId, { groupId: otherGroup });
    await answer(ofOtherGroup, member.athleteId, 'Senti a coxa');
    const response = await call(
      'GET',
      `/api/athletes/${member.athleteId}/week?week=${WEEK}`,
      coach,
    );
    expect(response.statusCode).toBe(200);
    const row = response
      .json<AthleteWeekJson>()
      .assignments.find((item) => item.id === ofOtherGroup);
    expect(row?.feedback).toBeNull();
    expect(JSON.stringify(response.json())).not.toContain('Senti a coxa');
  });

  it('answers 404 to a coach who does not coach the athlete and to another athlete', async () => {
    const { member } = await scenario();
    for (const who of [
      await caller(['coach']),
      await athleteCaller(),
      await guardianOf(await createAthlete()),
    ]) {
      const response = await call(
        'GET',
        `/api/athletes/${member.athleteId}/week?week=${WEEK}`,
        who,
      );
      expect(response.statusCode).toBe(404);
    }
  });

  it('answers 404 for an unknown athlete and 400 for a bad week', async () => {
    const management = await caller(['management']);
    expect((await call('GET', `/api/athletes/${MISSING_ID}/week`, management)).statusCode).toBe(
      404,
    );
    const athlete = await athleteCaller();
    expect(
      (await call('GET', `/api/athletes/${athlete.athleteId}/week?week=2026-W99`, athlete))
        .statusCode,
    ).toBe(400);
  });
});

describe('POST /assignments/:id/seen', () => {
  it('marks the assignment seen for a reached athlete, a guardian and a manager', async () => {
    const { member, coach, assignmentId } = await scenario();
    const guardian = await guardianOf(member.athleteId);
    for (const who of [member, guardian, coach]) {
      expect((await call('POST', `/api/assignments/${assignmentId}/seen`, who)).statusCode).toBe(
        204,
      );
      // Twice is fine: the marker is kept, not duplicated.
      expect((await call('POST', `/api/assignments/${assignmentId}/seen`, who)).statusCode).toBe(
        204,
      );
    }
    const views = await db()
      .select({ userId: trainingViews.userId })
      .from(trainingViews)
      .where(eq(trainingViews.assignmentId, assignmentId));
    expect(views.map((row) => row.userId).sort()).toEqual(
      [member.userId, guardian.userId, coach.userId].sort(),
    );
  });

  it('answers 404 to someone the assignment does not reach, with nothing written', async () => {
    const { assignmentId, groupId } = await scenario();
    const excluded = await athleteCaller();
    await addMember(groupId, excluded.athleteId);
    await db()
      .insert(trainingAssignmentExclusions)
      .values({ assignmentId, athleteId: excluded.athleteId });
    const before = await state();
    for (const who of [await athleteCaller(), excluded, await caller(['coach'])]) {
      expect((await call('POST', `/api/assignments/${assignmentId}/seen`, who)).statusCode).toBe(
        404,
      );
    }
    expect(await state()).toEqual(before);
  });
});

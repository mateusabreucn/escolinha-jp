import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser, type TestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  coaches,
  groupCoaches,
  groupMembers,
  groups,
  people,
  trainingAssignments,
  trainings,
  userRoles,
} from '../../db/schema/index.js';
import { createSession, resolveSession } from './auth.service.js';

const COOKIE = 'jp_session';
const PASSWORD = 'senha-muito-segura';

// 2026-12-01 at 23:00 in Rio Verde is already 2026-12-02 in UTC: "today" must be the local day.
const NOW = new Date('2026-12-02T02:00:00Z');
const TODAY = '2026-12-01';
const YESTERDAY = '2026-11-30';
const TOMORROW = '2026-12-02';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;

let counter = 0;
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

async function coachUser(fullName = 'Treinador'): Promise<TestUser & { coachId: string }> {
  const user = await createTestUser(db(), {
    email: `treinador-${counter++}@example.org`,
    password: PASSWORD,
    fullName,
    roles: ['coach'],
  });
  const [row] = await db()
    .select({ id: coaches.id })
    .from(coaches)
    .where(eq(coaches.userId, user.id));
  if (!row) throw new Error('createTestUser gave a coach no coaches row');
  return { ...user, coachId: row.id };
}

async function athlete(
  fullName = 'Atleta',
  status: 'active' | 'on_leave' | 'inactive' = 'active',
): Promise<{ id: string; personId: string }> {
  const [person] = await db().insert(people).values({ fullName }).returning({ id: people.id });
  if (!person) throw new Error('person insert returned nothing');
  const [row] = await db()
    .insert(athletes)
    .values({
      personId: person.id,
      registrationNumber: 5000 + counter++,
      enrolledAt: '2026-02-01',
      status,
    })
    .returning({ id: athletes.id });
  if (!row) throw new Error('athlete insert returned nothing');
  return { id: row.id, personId: person.id };
}

async function group(coachIds: { coachId: string; role?: 'lead' | 'assistant' }[]) {
  const [row] = await db()
    .insert(groups)
    .values({ name: `Grupo ${counter++}` })
    .returning({ id: groups.id });
  if (!row) throw new Error('group insert returned nothing');
  for (const { coachId, role } of coachIds) {
    await db()
      .insert(groupCoaches)
      .values({ groupId: row.id, coachId, role: role ?? 'lead' });
  }
  return row.id;
}

async function member(groupId: string, athleteId: string, leftAt: string | null = null) {
  await db().insert(groupMembers).values({ groupId, athleteId, joinedAt: '2026-03-01', leftAt });
}

async function training(ownerCoachId: string): Promise<string> {
  const [row] = await db()
    .insert(trainings)
    .values({ coachId: ownerCoachId, title: `Treino ${counter++}`, mode: 'prescribed' })
    .returning({ id: trainings.id });
  if (!row) throw new Error('training insert returned nothing');
  return row.id;
}

async function individualAssignment(createdBy: string, athleteId: string, date: string) {
  const [owner] = await db().select({ id: coaches.id }).from(coaches).limit(1);
  if (!owner) throw new Error('no coach to own the training');
  await db()
    .insert(trainingAssignments)
    .values({ trainingId: await training(owner.id), athleteId, date, createdBy });
}

async function coachedIdsOf(user: TestUser): Promise<string[] | undefined> {
  const { token } = await createSession(db(), user.id, { ip: null, userAgent: null });
  const resolved = await resolveSession(db(), token, NOW);
  return resolved?.actor.derived.coachedAthleteIds;
}

async function me(user: TestUser) {
  const { token } = await createSession(db(), user.id, { ip: null, userAgent: null });
  return app.inject({
    method: 'GET',
    url: '/api/auth/me',
    headers: { cookie: `${COOKIE}=${token}` },
  });
}

describe('actor.derived.coachedAthleteIds (M5-D1)', () => {
  it('holds the open members of the groups the coach is on, as lead or assistant', async () => {
    const coach = await coachUser();
    const other = await coachUser();
    const led = await group([{ coachId: coach.coachId }]);
    const assisted = await group([
      { coachId: other.coachId, role: 'lead' },
      { coachId: coach.coachId, role: 'assistant' },
    ]);
    const a = await athlete();
    const b = await athlete();
    await member(led, a.id);
    await member(assisted, b.id);

    expect((await coachedIdsOf(coach))?.sort()).toEqual([a.id, b.id].sort());
  });

  it('leaves out an athlete of a group the coach is not on (group A vs group B)', async () => {
    const coachA = await coachUser();
    const coachB = await coachUser();
    const groupA = await group([{ coachId: coachA.coachId }]);
    const groupB = await group([{ coachId: coachB.coachId }]);
    const inA = await athlete();
    const inB = await athlete();
    await member(groupA, inA.id);
    await member(groupB, inB.id);

    expect(await coachedIdsOf(coachA)).toEqual([inA.id]);
    expect(await coachedIdsOf(coachB)).toEqual([inB.id]);
  });

  it('leaves out an athlete whose membership was closed', async () => {
    const coach = await coachUser();
    const groupId = await group([{ coachId: coach.coachId }]);
    const left = await athlete();
    await member(groupId, left.id, '2026-06-01');

    expect(await coachedIdsOf(coach)).toEqual([]);
  });

  it('adds athletes of individual assignments the coach created, dated today or later', async () => {
    const coach = await coachUser();
    const today = await athlete();
    const tomorrow = await athlete();
    const yesterday = await athlete();
    await individualAssignment(coach.id, today.id, TODAY);
    await individualAssignment(coach.id, tomorrow.id, TOMORROW);
    await individualAssignment(coach.id, yesterday.id, YESTERDAY);

    expect((await coachedIdsOf(coach))?.sort()).toEqual([today.id, tomorrow.id].sort());
  });

  it("leaves out another coach's individual assignments and any group assignment", async () => {
    const coach = await coachUser();
    const other = await coachUser();
    const someoneElses = await athlete();
    await individualAssignment(other.id, someoneElses.id, TOMORROW);
    const othersGroup = await group([{ coachId: other.coachId }]);
    const inOthersGroup = await athlete();
    await member(othersGroup, inOthersGroup.id);
    const [owner] = await db().select({ id: coaches.id }).from(coaches).limit(1);
    await db()
      .insert(trainingAssignments)
      .values({
        trainingId: await training(owner!.id),
        groupId: othersGroup,
        date: TOMORROW,
        createdBy: coach.id,
      });

    expect(await coachedIdsOf(coach)).toEqual([]);
  });

  it('lists an athlete once when both a group and an individual assignment reach them', async () => {
    const coach = await coachUser();
    const groupId = await group([{ coachId: coach.coachId }]);
    const both = await athlete();
    await member(groupId, both.id);
    await individualAssignment(coach.id, both.id, TOMORROW);

    expect(await coachedIdsOf(coach)).toEqual([both.id]);
  });

  it('gives a user who lost the coach role nothing, though their rows remain', async () => {
    const coach = await coachUser();
    const groupId = await group([{ coachId: coach.coachId }]);
    const a = await athlete();
    await member(groupId, a.id);
    await individualAssignment(coach.id, a.id, TOMORROW);
    expect(await coachedIdsOf(coach)).toEqual([a.id]);

    await db()
      .delete(userRoles)
      .where(and(eq(userRoles.userId, coach.id), eq(userRoles.role, 'coach')));

    expect(await coachedIdsOf(coach)).toEqual([]);
  });

  it('loads nothing for a user without the coach role', async () => {
    const manager = await createTestUser(db(), {
      email: `gestao-${counter++}@example.org`,
      password: PASSWORD,
      roles: ['management'],
    });
    expect(await coachedIdsOf(manager)).toEqual([]);
  });

  it('leaves out the athletes of a deactivated group, and counts them again once reactivated', async () => {
    const coach = await coachUser();
    const groupId = await group([{ coachId: coach.coachId }]);
    const a = await athlete();
    await member(groupId, a.id);

    await db().update(groups).set({ active: false }).where(eq(groups.id, groupId));
    expect(await coachedIdsOf(coach)).toEqual([]);

    await db().update(groups).set({ active: true }).where(eq(groups.id, groupId));
    expect(await coachedIdsOf(coach)).toEqual([a.id]);
  });

  it('never counts an inactive athlete, through a group or an individual assignment', async () => {
    const coach = await coachUser();
    const groupId = await group([{ coachId: coach.coachId }]);
    const inGroup = await athlete('Inativo no Grupo', 'inactive');
    const individual = await athlete('Inativo Individual', 'inactive');
    await member(groupId, inGroup.id);
    await individualAssignment(coach.id, individual.id, TOMORROW);

    expect(await coachedIdsOf(coach)).toEqual([]);
  });

  it('counts an athlete on leave, through a group and an individual assignment', async () => {
    const coach = await coachUser();
    const groupId = await group([{ coachId: coach.coachId }]);
    const inGroup = await athlete('Afastado no Grupo', 'on_leave');
    const individual = await athlete('Afastado Individual', 'on_leave');
    await member(groupId, inGroup.id);
    await individualAssignment(coach.id, individual.id, TOMORROW);

    expect((await coachedIdsOf(coach))?.sort()).toEqual([inGroup.id, individual.id].sort());
  });

  it('keeps guardian links apart from coached athletes for a coach who is a guardian', async () => {
    const coach = await coachUser();
    const child = await athlete('Filho do Treinador');
    await db().insert(athleteGuardians).values({
      athleteId: child.id,
      guardianPersonId: coach.personId,
      relationship: 'father',
      isPrimary: true,
    });

    const { token } = await createSession(db(), coach.id, { ip: null, userAgent: null });
    const derived = (await resolveSession(db(), token, NOW))?.actor.derived;
    expect(derived?.guardianOfAthleteIds).toEqual([child.id]);
    expect(derived?.coachedAthleteIds).toEqual([]);
  });
});

describe('GET /api/auth/me for coaches (M5 spec §5)', () => {
  it('adds the coach id and the count of coached athletes, never the list', async () => {
    const coach = await coachUser('Carla Treinadora');
    const groupId = await group([{ coachId: coach.coachId }]);
    const a = await athlete();
    const b = await athlete();
    await member(groupId, a.id);
    await individualAssignment(coach.id, b.id, TODAY);

    const response = await me(coach);

    expect(response.statusCode).toBe(200);
    const body = response.json<Record<string, unknown>>();
    expect(body.coachId).toBe(coach.coachId);
    expect(body.coachedAthleteCount).toBe(2);
    expect(body.derived).toEqual({ athleteIds: [], guardianOfAthleteIds: [] });
    expect(response.body).not.toContain(a.id);
    expect(response.body).not.toContain(b.id);
    expect(response.body).not.toContain('coachedAthleteIds');
  });

  it('answers null and zero for a user who is not a coach', async () => {
    const user = await createTestUser(db(), {
      email: `sem-papel-${counter++}@example.org`,
      password: PASSWORD,
    });

    const body = (await me(user)).json<Record<string, unknown>>();

    expect(body.coachId).toBeNull();
    expect(body.coachedAthleteCount).toBe(0);
  });

  it('answers null for an ex-coach, whose coaches row is kept for history (M5-D4)', async () => {
    const coach = await coachUser();
    await db()
      .delete(userRoles)
      .where(and(eq(userRoles.userId, coach.id), eq(userRoles.role, 'coach')));

    const body = (await me(coach)).json<Record<string, unknown>>();

    expect(body.coachId).toBeNull();
    expect(body.coachedAthleteCount).toBe(0);
  });
});

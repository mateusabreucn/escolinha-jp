import type { StoredRole } from '@escolinha/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { expect } from 'vitest';
import type { Db } from '../../src/db/client.js';
import {
  athleteGuardians,
  athletes,
  coaches,
  groupCoaches,
  groupMembers,
  groups,
  people,
  trainingAssignments,
} from '../../src/db/schema/index.js';
import { createSession } from '../../src/modules/auth/auth.service.js';
import { TEST_APP_URL } from './test-config.js';
import { createTestUser } from './test-users.js';

// Fixtures for the feedback tests (M5 spec §5 Feedback): callers, a group with a coach and a
// member, a training with recorded items, and an assignment of it.

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';

export interface Caller {
  userId: string;
  personId: string;
  cookie: string;
  coachId: string | null;
}

export type AthleteCaller = Caller & { athleteId: string };

/** The training every scenario assigns: one timed item (4 sets), one plain, one jump (no sets). */
export const FEEDBACK_CONTENT = {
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
        { position: 2, exercise: 'Educativo de corrida' },
        {
          position: 3,
          exercise: 'Salto em distância',
          recordsResult: true,
          resultMeasurement: 'distance',
        },
      ],
    },
  ],
} as const;

export interface TrainingItems {
  timed: string;
  plain: string;
  jump: string;
}

export function feedbackFixtures(getDb: () => Db, getApp: () => FastifyInstance, prefix: string) {
  let counter = 0;
  let registration = 7000 + Math.floor(Math.random() * 1000) * 10;

  async function caller(roles: StoredRole[] = []): Promise<Caller> {
    const db = getDb();
    const user = await createTestUser(db, {
      email: `${prefix}-${counter++}-${Date.now()}@example.org`,
      password: PASSWORD,
      fullName: `Pessoa ${prefix} ${counter}`,
      roles,
      status: 'active',
    });
    const [coach] = await db
      .select({ id: coaches.id })
      .from(coaches)
      .where(eq(coaches.userId, user.id));
    const session = await createSession(db, user.id, { ip: null, userAgent: null });
    return {
      userId: user.id,
      personId: user.personId,
      cookie: session.token,
      coachId: coach?.id ?? null,
    };
  }

  async function createAthlete(personId?: string): Promise<string> {
    const db = getDb();
    let ownerId = personId;
    if (ownerId === undefined) {
      const [person] = await db
        .insert(people)
        .values({
          fullName: `Atleta ${registration}`,
          cpf: String(registration).padStart(11, '0'),
          rg: `RG${registration}`,
          birthDate: '2012-05-01',
          contactEmail: `atleta-${prefix}-${registration}@example.org`,
        })
        .returning({ id: people.id });
      ownerId = person!.id;
    }
    const [athlete] = await db
      .insert(athletes)
      .values({ personId: ownerId, registrationNumber: registration++, enrolledAt: '2026-02-01' })
      .returning({ id: athletes.id });
    return athlete!.id;
  }

  async function athleteCaller(): Promise<AthleteCaller> {
    const who = await caller();
    return { ...who, athleteId: await createAthlete(who.personId) };
  }

  async function guardianOf(athleteId: string): Promise<Caller> {
    const who = await caller();
    await getDb()
      .insert(athleteGuardians)
      .values({ athleteId, guardianPersonId: who.personId, relationship: 'mother' });
    return who;
  }

  async function createGroup(coach: Caller): Promise<string> {
    const db = getDb();
    const [row] = await db
      .insert(groups)
      .values({ name: `Grupo ${prefix} ${counter++}` })
      .returning({ id: groups.id });
    await db
      .insert(groupCoaches)
      .values({ groupId: row!.id, coachId: coach.coachId!, role: 'lead' });
    return row!.id;
  }

  async function addMember(groupId: string, athleteId: string, joinedAt = '2026-11-01') {
    await getDb().insert(groupMembers).values({ groupId, athleteId, joinedAt });
  }

  function call(
    method: string,
    url: string,
    who: Caller | null,
    payload?: unknown,
  ): Promise<LightMyRequestResponse> {
    const headers: Record<string, string> = {};
    if (method !== 'GET') headers.origin = TEST_APP_URL;
    return getApp().inject({
      method: method as 'GET',
      url,
      headers,
      ...(who ? { cookies: { [COOKIE]: who.cookie } } : {}),
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });
  }

  async function createTraining(owner: Caller): Promise<{ id: string; items: TrainingItems }> {
    const created = await call('POST', '/api/trainings', owner, {
      title: `Treino ${prefix} ${counter++}`,
      ...FEEDBACK_CONTENT,
    });
    expect(created.statusCode).toBe(201);
    const body = created.json<{
      id: string;
      blocks: { items: { id: string; position: number }[] }[];
    }>();
    const items = body.blocks[0]!.items;
    const at = (position: number) => items.find((item) => item.position === position)!.id;
    return { id: body.id, items: { timed: at(1), plain: at(2), jump: at(3) } };
  }

  async function insertAssignment(
    trainingId: string,
    target: { groupId: string } | { athleteId: string },
    values: { date: string; createdBy?: string },
  ): Promise<string> {
    const [row] = await getDb()
      .insert(trainingAssignments)
      .values({ trainingId, date: values.date, createdBy: values.createdBy ?? null, ...target })
      .returning({ id: trainingAssignments.id });
    return row!.id;
  }

  /** A group with a coach and one member (with a login), and a training assigned on `date`. */
  async function scenario(date: string) {
    const coach = await caller(['coach']);
    const groupId = await createGroup(coach);
    const member = await athleteCaller();
    await addMember(groupId, member.athleteId);
    const training = await createTraining(coach);
    const assignmentId = await insertAssignment(
      training.id,
      { groupId },
      { date, createdBy: coach.userId },
    );
    return { coach, groupId, member, training, items: training.items, assignmentId };
  }

  return {
    caller,
    createAthlete,
    athleteCaller,
    guardianOf,
    createGroup,
    addMember,
    call,
    createTraining,
    insertAssignment,
    scenario,
  };
}

export const errorOf = (response: { json: <T>() => T }) =>
  response.json<{ error: { code: string; message: string } }>().error;

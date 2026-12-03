import type { StoredRole } from '@escolinha/shared';
import { and, asc, eq, like } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteModalities,
  athletes,
  auditLogs,
  categories,
  coaches,
  groupCoaches,
  groupMembers,
  groupRecommendedModalities,
  groups,
  modalities,
  people,
  technicalLevels,
  userRoles,
  users,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

// 2026-12-01 at 23:00 in Rio Verde is already 2026-12-02 in UTC: "today" is the local day.
const NOW = new Date('2026-12-02T02:00:00Z');
const TODAY = '2026-12-01';
const YESTERDAY = '2026-11-30';
const TOMORROW = '2026-12-02';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

const levelIds: Record<string, string> = {};
const categoryIds: Record<string, string> = {};
const modalityIds: Record<string, string> = {};

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });

  for (const [position, name] of ['Iniciante', 'Avançado'].entries()) {
    const [row] = await db().insert(technicalLevels).values({ name, position }).returning();
    levelIds[name] = row!.id;
  }
  const categoryRows = [
    { name: 'Sub-14', ageMin: 12, ageMax: 13 },
    { name: 'Sub-16', ageMin: 14, ageMax: 15 },
  ];
  for (const [position, row] of categoryRows.entries()) {
    const [created] = await db()
      .insert(categories)
      .values({ ...row, position })
      .returning();
    categoryIds[row.name] = created!.id;
  }
  const [corridas] = await db().insert(modalities).values({ name: 'Corridas' }).returning();
  modalityIds['Corridas'] = corridas!.id;
  const [cem] = await db()
    .insert(modalities)
    .values({ name: '100 metros', parentId: corridas!.id })
    .returning();
  modalityIds['100 metros'] = cem!.id;
  const [saltos] = await db().insert(modalities).values({ name: 'Saltos' }).returning();
  modalityIds['Saltos'] = saltos!.id;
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
  /** `coaches.id`, for coach callers. */
  coachId: string | null;
  fullName: string;
}

let counter = 0;

async function caller(
  roles: StoredRole[] = [],
  options: { status?: 'active' | 'inactive'; fullName?: string } = {},
): Promise<Caller> {
  const fullName = options.fullName ?? `Pessoa ${counter}`;
  const user = await createTestUser(db(), {
    email: `grupos-${counter++}@example.org`,
    password: PASSWORD,
    fullName,
    roles,
    status: options.status ?? 'active',
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  const [coach] = await db()
    .select({ id: coaches.id })
    .from(coaches)
    .where(eq(coaches.userId, user.id));
  return {
    userId: user.id,
    personId: user.personId,
    cookie: session.token,
    coachId: coach?.id ?? null,
    fullName,
  };
}

interface AthleteInput {
  fullName?: string;
  birthDate?: string | null;
  status?: 'active' | 'on_leave' | 'inactive';
  level?: string;
  modalities?: string[];
}

let registration = 7000;

async function createAthlete(input: AthleteInput = {}): Promise<string> {
  const [person] = await db()
    .insert(people)
    .values({
      fullName: input.fullName ?? `Atleta ${registration}`,
      birthDate: input.birthDate === undefined ? '2013-04-10' : input.birthDate,
      cpf: `9${String(registration).padStart(10, '0')}`,
      contactEmail: 'segredo@example.org',
    })
    .returning({ id: people.id });
  const [athlete] = await db()
    .insert(athletes)
    .values({
      personId: person!.id,
      registrationNumber: registration++,
      technicalLevelId: input.level ? levelIds[input.level]! : null,
      status: input.status ?? 'active',
      enrolledAt: '2026-02-01',
      bloodType: 'O+',
      allergies: 'amendoim',
    })
    .returning({ id: athletes.id });
  for (const name of input.modalities ?? []) {
    await db()
      .insert(athleteModalities)
      .values({ athleteId: athlete!.id, modalityId: modalityIds[name]!, startedAt: '2026-02-01' });
  }
  return athlete!.id;
}

interface GroupInput {
  name?: string;
  active?: boolean;
  coaches?: { coach: Caller; role?: 'lead' | 'assistant' }[];
  level?: string;
  category?: string;
  modalities?: string[];
}

async function createGroup(input: GroupInput = {}): Promise<string> {
  const [row] = await db()
    .insert(groups)
    .values({
      name: input.name ?? `Grupo ${counter++}`,
      active: input.active ?? true,
      recommendedLevelId: input.level ? levelIds[input.level]! : null,
      recommendedCategoryId: input.category ? categoryIds[input.category]! : null,
    })
    .returning({ id: groups.id });
  for (const { coach, role } of input.coaches ?? []) {
    await db()
      .insert(groupCoaches)
      .values({ groupId: row!.id, coachId: coach.coachId!, role: role ?? 'lead' });
  }
  for (const name of input.modalities ?? []) {
    await db()
      .insert(groupRecommendedModalities)
      .values({ groupId: row!.id, modalityId: modalityIds[name]! });
  }
  return row!.id;
}

async function addMember(
  groupId: string,
  athleteId: string,
  joinedAt = '2026-03-01',
  leftAt: string | null = null,
) {
  await db().insert(groupMembers).values({ groupId, athleteId, joinedAt, leftAt });
}

interface Ref {
  id: string;
  name: string;
}

interface MemberBody {
  athleteId: string;
  fullName: string;
  category: Ref | null;
  technicalLevel: Ref | null;
  status: string;
  joinedAt: string;
  leftAt: string | null;
}

interface GroupBody {
  id: string;
  name: string;
  color: string | null;
  active: boolean;
  recommendedLevel: Ref | null;
  recommendedCategory: Ref | null;
  modalities: Ref[];
  coaches: { coachId: string; userId: string; name: string; role: string; active: boolean }[];
  memberCount: number;
}

/** Every body the groups routes answer with, loosely: the tests assert on what they read. */
interface Body extends GroupBody {
  error: { code: string; message: string };
  members: MemberBody[];
  athletes: Omit<MemberBody, 'status' | 'joinedAt' | 'leftAt'>[];
  results: { athleteId: string; result: string }[];
  athleteId: string;
  joinedAt: string;
  leftAt: string;
}

interface Response<T> {
  status: number;
  body: T;
}

async function call<T = Body>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  url: string,
  who: Caller | null,
  payload?: unknown,
): Promise<Response<T>> {
  const response = await app.inject({
    method,
    url,
    headers: {
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
    },
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
  return { status: response.statusCode, body: (response.body ? response.json() : undefined) as T };
}

/** Every row the groups module can write, so a denied call can prove nothing changed. */
async function snapshot() {
  return JSON.stringify({
    groups: await db().select().from(groups).orderBy(asc(groups.id)),
    coaches: await db()
      .select()
      .from(groupCoaches)
      .orderBy(asc(groupCoaches.groupId), asc(groupCoaches.coachId)),
    members: await db().select().from(groupMembers).orderBy(asc(groupMembers.id)),
    modalities: await db()
      .select()
      .from(groupRecommendedModalities)
      .orderBy(asc(groupRecommendedModalities.groupId), asc(groupRecommendedModalities.modalityId)),
    audit: (await db().select().from(auditLogs).orderBy(asc(auditLogs.id))).length,
  });
}

async function auditActions(entityId: string): Promise<string[]> {
  const rows = await db()
    .select({ action: auditLogs.action })
    .from(auditLogs)
    .where(and(eq(auditLogs.entityId, entityId), like(auditLogs.action, 'group.%')))
    .orderBy(asc(auditLogs.id));
  return rows.map((row) => row.action);
}

async function auditChanges(entityId: string, action: string) {
  const rows = await db()
    .select({ changes: auditLogs.changes })
    .from(auditLogs)
    .where(and(eq(auditLogs.entityId, entityId), eq(auditLogs.action, action)))
    .orderBy(asc(auditLogs.id));
  return rows.map((row) => row.changes as Record<string, { before: unknown; after: unknown }>);
}

async function membersOf(groupId: string, athleteId: string) {
  return db()
    .select()
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.athleteId, athleteId)))
    .orderBy(asc(groupMembers.joinedAt));
}

// Coaches

describe('GET /api/coaches', () => {
  it('answers 401 without a session', async () => {
    expect((await call<Ref[]>('GET', '/api/coaches', null)).status).toBe(401);
  });

  it('answers 403 to a caller who is neither staff nor a coach, and to an athlete', async () => {
    const nobody = await caller();
    expect((await call<Ref[]>('GET', '/api/coaches', nobody)).status).toBe(403);
  });

  it('lists active users who hold the coach role, with only id and name', async () => {
    const active = await caller(['coach'], { fullName: 'Carla Treinadora' });
    const inactiveUser = await caller(['coach'], { status: 'inactive', fullName: 'Inativo' });
    const exCoach = await caller(['coach'], { fullName: 'Ex Treinador' });
    await db().delete(userRoles).where(eq(userRoles.userId, exCoach.userId));
    const management = await caller(['management'], { fullName: 'Só Gestão' });

    const response = await call<Ref[]>('GET', '/api/coaches', management);

    expect(response.status).toBe(200);
    const ids = response.body.map((coach: { id: string }) => coach.id);
    expect(ids).toContain(active.coachId);
    expect(ids).not.toContain(inactiveUser.coachId);
    expect(ids).not.toContain(exCoach.coachId);
    const carla = response.body.find((coach: { id: string }) => coach.id === active.coachId);
    expect(carla).toEqual({ id: active.coachId, name: 'Carla Treinadora' });
  });

  it('is open to a coach', async () => {
    const coach = await caller(['coach']);
    expect((await call<Ref[]>('GET', '/api/coaches', coach)).status).toBe(200);
  });
});

// Create

describe('POST /api/groups', () => {
  it('answers 401 without a session and changes nothing', async () => {
    const before = await snapshot();
    expect((await call('POST', '/api/groups', null, { name: 'Sub-14' })).status).toBe(401);
    expect(await snapshot()).toBe(before);
  });

  it('answers 403 to an athlete or a guardian with no staff or coach role, and changes nothing', async () => {
    const nobody = await caller();
    const before = await snapshot();
    const response = await call('POST', '/api/groups', nobody, { name: 'Invasor' });
    expect(response.status).toBe(403);
    expect(await snapshot()).toBe(before);
  });

  it('lets management create a group with no coach and writes group.create', async () => {
    const management = await caller(['management']);

    const response = await call('POST', '/api/groups', management, {
      name: '  Sub-14 manhã  ',
      color: '#1F6FEB',
      recommendedLevelId: levelIds['Iniciante'],
      recommendedCategoryId: categoryIds['Sub-14'],
      modalityIds: [modalityIds['Corridas'], modalityIds['Saltos']],
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      name: 'Sub-14 manhã',
      color: '#1F6FEB',
      active: true,
      recommendedLevel: { id: levelIds['Iniciante'], name: 'Iniciante' },
      recommendedCategory: { id: categoryIds['Sub-14'], name: 'Sub-14' },
      coaches: [],
      memberCount: 0,
    });
    expect(response.body.modalities.map((m: { name: string }) => m.name).sort()).toEqual([
      'Corridas',
      'Saltos',
    ]);
    expect(await auditActions(response.body.id)).toEqual(['group.create']);
  });

  it('makes a coach who creates a group its lead', async () => {
    const coach = await caller(['coach'], { fullName: 'Rafael' });

    const response = await call('POST', '/api/groups', coach, { name: 'Do Rafael' });

    expect(response.status).toBe(201);
    expect(response.body.coaches).toEqual([
      { coachId: coach.coachId, userId: coach.userId, name: 'Rafael', role: 'lead', active: true },
    ]);
    const rows = await db()
      .select()
      .from(groupCoaches)
      .where(eq(groupCoaches.groupId, response.body.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ coachId: coach.coachId, role: 'lead' });
  });

  it('does not add a lead when management without the coach role creates a group', async () => {
    const management = await caller(['management']);
    const response = await call('POST', '/api/groups', management, { name: 'Sem treinador' });
    expect(response.body.coaches).toEqual([]);
  });

  it.each([
    ['an empty name', { name: '   ' }],
    ['a missing name', {}],
    ['a colour that is not a hex code', { name: 'X', color: 'azul' }],
    ['an unknown level', { name: 'X', recommendedLevelId: MISSING_ID }],
    ['an unknown category', { name: 'X', recommendedCategoryId: MISSING_ID }],
    ['an unknown modality', { name: 'X', modalityIds: [MISSING_ID] }],
    [
      'a repeated modality',
      { name: 'X', modalityIds: [modalityIds['Saltos'], modalityIds['Saltos']] },
    ],
  ])('answers 400 for %s and changes nothing', async (_label, body) => {
    const management = await caller(['management']);
    const before = await snapshot();
    const response = await call('POST', '/api/groups', management, body);
    expect(response.status).toBe(400);
    expect(await snapshot()).toBe(before);
  });

  it('refuses an inactive level, category or modality with 400', async () => {
    const management = await caller(['management']);
    const [retired] = await db()
      .insert(technicalLevels)
      .values({ name: 'Aposentado', position: 99, active: false })
      .returning();
    const response = await call('POST', '/api/groups', management, {
      name: 'X',
      recommendedLevelId: retired!.id,
    });
    expect(response.status).toBe(400);
  });
});

// Read

describe('GET /api/groups and GET /api/groups/:id', () => {
  it('answers 401 without a session', async () => {
    const id = await createGroup();
    expect((await call<GroupBody[]>('GET', '/api/groups', null)).status).toBe(401);
    expect((await call('GET', `/api/groups/${id}`, null)).status).toBe(401);
  });

  it('answers 403 on the list and 404 on one group to someone who is neither staff nor coach', async () => {
    const id = await createGroup();
    const nobody = await caller();
    expect((await call<GroupBody[]>('GET', '/api/groups', nobody)).status).toBe(403);
    expect((await call('GET', `/api/groups/${id}`, nobody)).status).toBe(404);
  });

  it('answers 404 for an unknown group and 400 for a malformed id', async () => {
    const management = await caller(['management']);
    expect((await call('GET', `/api/groups/${MISSING_ID}`, management)).status).toBe(404);
    expect((await call('GET', '/api/groups/not-a-uuid', management)).status).toBe(400);
  });

  it('shows any group to any coach, with coach names, hints and the current member count', async () => {
    const lead = await caller(['coach'], { fullName: 'Ana Líder' });
    const assistant = await caller(['coach'], { fullName: 'Bia Auxiliar' });
    const outsider = await caller(['coach']);
    const id = await createGroup({
      coaches: [{ coach: lead }, { coach: assistant, role: 'assistant' }],
      level: 'Iniciante',
      category: 'Sub-14',
      modalities: ['Saltos'],
    });
    const inside = await createAthlete();
    const left = await createAthlete();
    await addMember(id, inside);
    await addMember(id, left, '2026-03-01', '2026-06-01');

    const response = await call('GET', `/api/groups/${id}`, outsider);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id,
      active: true,
      memberCount: 1,
      recommendedLevel: { name: 'Iniciante' },
      recommendedCategory: { name: 'Sub-14' },
      modalities: [{ id: modalityIds['Saltos'], name: 'Saltos' }],
    });
    expect(response.body.coaches).toEqual([
      { coachId: lead.coachId, userId: lead.userId, name: 'Ana Líder', role: 'lead', active: true },
      {
        coachId: assistant.coachId,
        userId: assistant.userId,
        name: 'Bia Auxiliar',
        role: 'assistant',
        active: true,
      },
    ]);
  });

  it('gives each coach of a group their own userId, on the list and on the detail', async () => {
    const management = await caller(['management']);
    const lead = await caller(['coach'], { fullName: 'Lia Líder' });
    const assistant = await caller(['coach'], { fullName: 'Ari Auxiliar' });
    const id = await createGroup({
      name: 'Duplas-userid',
      coaches: [{ coach: lead }, { coach: assistant, role: 'assistant' }],
    });
    const expected = [
      { coachId: lead.coachId, userId: lead.userId, role: 'lead' },
      { coachId: assistant.coachId, userId: assistant.userId, role: 'assistant' },
    ];
    const pick = (coaches: GroupBody['coaches']) =>
      coaches.map(({ coachId, userId, role }) => ({ coachId, userId, role }));

    const detail = await call('GET', `/api/groups/${id}`, management);
    const list = await call<GroupBody[]>('GET', '/api/groups?search=Duplas-userid', management);

    expect(lead.userId).not.toBe(assistant.userId);
    expect(pick(detail.body.coaches)).toEqual(expected);
    expect(list.body.map((g) => g.id)).toEqual([id]);
    expect(pick(list.body[0]!.coaches)).toEqual(expected);
  });

  it('carries the userId of a former coach kept on the group', async () => {
    const management = await caller(['management']);
    const lead = await caller(['coach']);
    const ex = await caller(['coach']);
    await db().delete(userRoles).where(eq(userRoles.userId, ex.userId));
    const id = await createGroup({
      name: 'Ex-userid',
      coaches: [{ coach: lead }, { coach: ex, role: 'assistant' }],
    });

    const detail = await call('GET', `/api/groups/${id}`, management);
    const list = await call<GroupBody[]>('GET', '/api/groups?search=Ex-userid', management);

    expect(list.body.map((g) => g.id)).toEqual([id]);
    for (const coaches of [detail.body.coaches, list.body[0]!.coaches]) {
      expect(coaches.find((c) => c.coachId === ex.coachId)).toMatchObject({
        userId: ex.userId,
        active: false,
      });
      expect(coaches.find((c) => c.coachId === lead.coachId)).toMatchObject({
        userId: lead.userId,
        active: true,
      });
    }
  });

  it('lists only active groups by default, inactive ones with ?active=false, all with ?active=all', async () => {
    const management = await caller(['management']);
    const live = await createGroup({ name: 'Ativo-lista' });
    const dead = await createGroup({ name: 'Inativo-lista', active: false });

    const defaults = await call<GroupBody[]>('GET', '/api/groups?search=-lista', management);
    const inactive = await call<GroupBody[]>(
      'GET',
      '/api/groups?search=-lista&active=false',
      management,
    );
    const all = await call<GroupBody[]>('GET', '/api/groups?search=-lista&active=all', management);

    expect(defaults.body.map((g: { id: string }) => g.id)).toEqual([live]);
    expect(inactive.body.map((g: { id: string }) => g.id)).toEqual([dead]);
    expect(all.body.map((g: { id: string }) => g.id).sort()).toEqual([live, dead].sort());
  });

  it('narrows to the groups the caller coaches with ?mine=true', async () => {
    const coach = await caller(['coach']);
    const other = await caller(['coach']);
    const mine = await createGroup({ name: 'Meu-mine', coaches: [{ coach }] });
    const assisted = await createGroup({
      name: 'Auxilio-mine',
      coaches: [{ coach: other }, { coach, role: 'assistant' }],
    });
    await createGroup({ name: 'Alheio-mine', coaches: [{ coach: other }] });

    const response = await call<GroupBody[]>('GET', '/api/groups?mine=true&search=-mine', coach);

    expect(response.body.map((g: { id: string }) => g.id).sort()).toEqual([mine, assisted].sort());
  });

  it('answers an empty list to ?mine=true for staff who do not coach', async () => {
    const management = await caller(['management']);
    await createGroup({ coaches: [{ coach: await caller(['coach']) }] });
    const response = await call<GroupBody[]>('GET', '/api/groups?mine=true', management);
    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it('searches by name, ignoring case and treating % as text', async () => {
    const management = await caller(['management']);
    const id = await createGroup({ name: 'Velocistas Noite' });
    await createGroup({ name: 'Outro' });

    const found = await call<GroupBody[]>('GET', '/api/groups?search=velocistas', management);
    const wildcard = await call<GroupBody[]>('GET', '/api/groups?search=%25', management);

    expect(found.body.map((g: { id: string }) => g.id)).toEqual([id]);
    expect(wildcard.body).toEqual([]);
  });

  it('answers 400 for an invalid ?active value', async () => {
    const management = await caller(['management']);
    expect((await call<GroupBody[]>('GET', '/api/groups?active=maybe', management)).status).toBe(
      400,
    );
  });
});

// Update

describe('PATCH /api/groups/:id', () => {
  it('answers 401 without a session and changes nothing', async () => {
    const id = await createGroup();
    const before = await snapshot();
    expect((await call('PATCH', `/api/groups/${id}`, null, { name: 'X' })).status).toBe(401);
    expect(await snapshot()).toBe(before);
  });

  it('answers 403 to a coach of another group and changes nothing', async () => {
    const owner = await caller(['coach']);
    const stranger = await caller(['coach']);
    const id = await createGroup({ name: 'Original', coaches: [{ coach: owner }] });
    const before = await snapshot();

    const response = await call('PATCH', `/api/groups/${id}`, stranger, { name: 'Roubado' });

    expect(response.status).toBe(403);
    expect(await snapshot()).toBe(before);
  });

  it('answers 404 to someone with no staff or coach role', async () => {
    const id = await createGroup();
    const before = await snapshot();
    const response = await call('PATCH', `/api/groups/${id}`, await caller(), { name: 'X' });
    expect(response.status).toBe(404);
    expect(await snapshot()).toBe(before);
  });

  it('lets a group coach, lead or assistant, and management change the group and audits it', async () => {
    const lead = await caller(['coach']);
    const assistant = await caller(['coach']);
    const management = await caller(['management']);
    const id = await createGroup({
      name: 'Antes',
      coaches: [{ coach: lead }, { coach: assistant, role: 'assistant' }],
    });

    expect((await call('PATCH', `/api/groups/${id}`, lead, { name: 'Pelo líder' })).status).toBe(
      200,
    );
    expect(
      (await call('PATCH', `/api/groups/${id}`, assistant, { color: '#112233' })).body.color,
    ).toBe('#112233');
    const final = await call('PATCH', `/api/groups/${id}`, management, { name: 'Pela gestão' });
    expect(final.body.name).toBe('Pela gestão');
    expect(await auditActions(id)).toEqual(['group.update', 'group.update', 'group.update']);
  });

  it('replaces the modalities, clears hints with null and keeps what is not sent', async () => {
    const management = await caller(['management']);
    const id = await createGroup({
      level: 'Iniciante',
      category: 'Sub-14',
      modalities: ['Saltos'],
    });

    const response = await call('PATCH', `/api/groups/${id}`, management, {
      recommendedLevelId: null,
      modalityIds: [modalityIds['Corridas']],
    });

    expect(response.status).toBe(200);
    expect(response.body.recommendedLevel).toBeNull();
    expect(response.body.recommendedCategory).toMatchObject({ name: 'Sub-14' });
    expect(response.body.modalities).toEqual([{ id: modalityIds['Corridas'], name: 'Corridas' }]);
  });

  it('writes no audit entry when nothing changes', async () => {
    const management = await caller(['management']);
    const id = await createGroup({ name: 'Igual' });
    await call('PATCH', `/api/groups/${id}`, management, { name: 'Igual' });
    expect(await auditActions(id)).toEqual([]);
  });

  it('answers 400 for an empty name or an unknown level, changing nothing', async () => {
    const management = await caller(['management']);
    const id = await createGroup({ name: 'Firme' });
    const before = await snapshot();
    expect((await call('PATCH', `/api/groups/${id}`, management, { name: '' })).status).toBe(400);
    expect(
      (await call('PATCH', `/api/groups/${id}`, management, { recommendedLevelId: MISSING_ID }))
        .status,
    ).toBe(400);
    expect(await snapshot()).toBe(before);
  });

  it('answers 409 group_inactive for a deactivated group, for management too', async () => {
    const management = await caller(['management']);
    const id = await createGroup({ active: false });
    const before = await snapshot();
    const response = await call('PATCH', `/api/groups/${id}`, management, { name: 'Novo' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('group_inactive');
    expect(await snapshot()).toBe(before);
  });
});

// Deactivate and reactivate

describe('POST /api/groups/:id/deactivate and /reactivate', () => {
  it('answers 401 without a session and changes nothing', async () => {
    const id = await createGroup();
    const before = await snapshot();
    expect((await call('POST', `/api/groups/${id}/deactivate`, null)).status).toBe(401);
    expect((await call('POST', `/api/groups/${id}/reactivate`, null)).status).toBe(401);
    expect(await snapshot()).toBe(before);
  });

  it('answers 403 to a coach of another group, changing nothing', async () => {
    const lead = await caller(['coach']);
    const stranger = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach: lead }] });
    const before = await snapshot();

    expect((await call('POST', `/api/groups/${id}/deactivate`, stranger)).status).toBe(403);
    expect(await snapshot()).toBe(before);

    const dead = await createGroup({ active: false, coaches: [{ coach: lead }] });
    const beforeDead = await snapshot();
    expect((await call('POST', `/api/groups/${dead}/reactivate`, stranger)).status).toBe(403);
    expect(await snapshot()).toBe(beforeDead);
  });

  it('lets an assistant deactivate and reactivate, audited (DEV-181: lead and assistant are equal)', async () => {
    const lead = await caller(['coach']);
    const assistant = await caller(['coach']);
    const id = await createGroup({
      coaches: [{ coach: lead }, { coach: assistant, role: 'assistant' }],
    });

    const off = await call('POST', `/api/groups/${id}/deactivate`, assistant);
    const on = await call('POST', `/api/groups/${id}/reactivate`, assistant);

    expect(off.status).toBe(200);
    expect(off.body.active).toBe(false);
    expect(on.status).toBe(200);
    expect(on.body.active).toBe(true);
    expect(await auditActions(id)).toEqual(['group.deactivate', 'group.reactivate']);
  });

  it('lets the lead and management deactivate and reactivate, and audits both', async () => {
    const lead = await caller(['coach']);
    const management = await caller(['management']);
    const id = await createGroup({ coaches: [{ coach: lead }] });

    const off = await call('POST', `/api/groups/${id}/deactivate`, lead);
    expect(off.status).toBe(200);
    expect(off.body.active).toBe(false);
    const on = await call('POST', `/api/groups/${id}/reactivate`, management);
    expect(on.status).toBe(200);
    expect(on.body.active).toBe(true);
    expect(await auditActions(id)).toEqual(['group.deactivate', 'group.reactivate']);
  });

  it('keeps the memberships open when a group is deactivated (M5-D16)', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete();
    await addMember(id, athlete);

    await call('POST', `/api/groups/${id}/deactivate`, management);

    const [row] = await membersOf(id, athlete);
    expect(row?.leftAt).toBeNull();
    const roster = await call('GET', `/api/groups/${id}/members`, management);
    expect(roster.body.members).toHaveLength(1);
  });

  it('answers 409 when the group is already in the requested state', async () => {
    const management = await caller(['management']);
    const live = await createGroup();
    const dead = await createGroup({ active: false });
    const reactivateLive = await call('POST', `/api/groups/${live}/reactivate`, management);
    const deactivateDead = await call('POST', `/api/groups/${dead}/deactivate`, management);
    expect(reactivateLive.status).toBe(409);
    expect(reactivateLive.body.error.code).toBe('group_active');
    expect(deactivateDead.status).toBe(409);
    expect(deactivateDead.body.error.code).toBe('group_inactive');
  });

  it('answers 404 for an unknown group', async () => {
    const management = await caller(['management']);
    expect((await call('POST', `/api/groups/${MISSING_ID}/deactivate`, management)).status).toBe(
      404,
    );
  });
});

// Coaches of a group

describe('PUT /api/groups/:id/coaches', () => {
  const put = (id: string, who: Caller | null, list: unknown) =>
    call('PUT', `/api/groups/${id}/coaches`, who, { coaches: list });

  it('answers 401 without a session and changes nothing', async () => {
    const id = await createGroup();
    const before = await snapshot();
    expect((await put(id, null, [])).status).toBe(401);
    expect(await snapshot()).toBe(before);
  });

  it('answers 403 to a coach of another group and changes nothing', async () => {
    const owner = await caller(['coach']);
    const stranger = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach: owner }] });
    const before = await snapshot();

    const response = await put(id, stranger, [{ coachId: stranger.coachId, role: 'lead' }]);

    expect(response.status).toBe(403);
    expect(await snapshot()).toBe(before);
  });

  it('answers 404 to someone with no staff or coach role', async () => {
    const id = await createGroup();
    const before = await snapshot();
    expect((await put(id, await caller(), [])).status).toBe(404);
    expect(await snapshot()).toBe(before);
  });

  it('replaces the list, audits each added and removed coach, and returns the group', async () => {
    const management = await caller(['management']);
    const keep = await caller(['coach']);
    const drop = await caller(['coach']);
    const added = await caller(['coach'], { fullName: 'Nova Auxiliar' });
    const id = await createGroup({
      coaches: [{ coach: keep }, { coach: drop, role: 'assistant' }],
    });

    const response = await put(id, management, [
      { coachId: keep.coachId, role: 'lead' },
      { coachId: added.coachId, role: 'assistant' },
    ]);

    expect(response.status).toBe(200);
    expect(response.body.coaches.map((c: { coachId: string }) => c.coachId).sort()).toEqual(
      [keep.coachId, added.coachId].sort(),
    );
    expect((await auditActions(id)).sort()).toEqual(['group.coach_add', 'group.coach_remove']);
    const rows = await db().select().from(groupCoaches).where(eq(groupCoaches.groupId, id));
    expect(rows).toHaveLength(2);
  });

  it('records a role change as group.update, not as a removal and an addition', async () => {
    const management = await caller(['management']);
    const a = await caller(['coach']);
    const b = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach: a }, { coach: b, role: 'assistant' }] });

    await put(id, management, [
      { coachId: a.coachId, role: 'assistant' },
      { coachId: b.coachId, role: 'lead' },
    ]);

    expect(await auditActions(id)).toEqual(['group.update', 'group.update']);
  });

  it('lets an assistant of the group manage the coaches', async () => {
    const lead = await caller(['coach']);
    const assistant = await caller(['coach']);
    const id = await createGroup({
      coaches: [{ coach: lead }, { coach: assistant, role: 'assistant' }],
    });
    const response = await put(id, assistant, [{ coachId: lead.coachId, role: 'lead' }]);
    expect(response.status).toBe(200);
  });

  it('allows an empty list (a group with no coach is allowed, M5-D3)', async () => {
    const management = await caller(['management']);
    const coach = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach }] });
    const response = await put(id, management, []);
    expect(response.status).toBe(200);
    expect(response.body.coaches).toEqual([]);
    expect(await auditActions(id)).toEqual(['group.coach_remove']);
  });

  it('accepts a list where nobody leads (DEV-181: no "at least one lead" rule)', async () => {
    const management = await caller(['management']);
    const coach = await caller(['coach']);
    const keep = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach: keep }] });

    const response = await put(id, management, [{ coachId: coach.coachId, role: 'assistant' }]);

    expect(response.status).toBe(200);
    expect(response.body.coaches.map((c) => c.coachId)).toEqual([coach.coachId]);
  });

  it('accepts entries without a role: a new coach is added, a listed one keeps theirs', async () => {
    const management = await caller(['management']);
    const lead = await caller(['coach']);
    const added = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach: lead }] });

    const response = await put(id, management, [
      { coachId: lead.coachId },
      { coachId: added.coachId },
    ]);

    expect(response.status).toBe(200);
    expect(response.body.coaches.map((c) => c.coachId).sort()).toEqual(
      [lead.coachId, added.coachId].sort(),
    );
    expect(await auditActions(id)).toEqual(['group.coach_add']);
  });

  it('accepts several leads', async () => {
    const management = await caller(['management']);
    const a = await caller(['coach']);
    const b = await caller(['coach']);
    const id = await createGroup();
    const response = await put(id, management, [
      { coachId: a.coachId, role: 'lead' },
      { coachId: b.coachId, role: 'lead' },
    ]);
    expect(response.status).toBe(200);
  });

  it('answers 400 invalid_coach for an unknown coach, an inactive user and a user who lost the role', async () => {
    const management = await caller(['management']);
    const good = await caller(['coach']);
    const inactive = await caller(['coach'], { status: 'inactive' });
    const exCoach = await caller(['coach']);
    await db().delete(userRoles).where(eq(userRoles.userId, exCoach.userId));
    const id = await createGroup();
    const before = await snapshot();

    for (const bad of [MISSING_ID, inactive.coachId, exCoach.coachId]) {
      const response = await put(id, management, [
        { coachId: good.coachId, role: 'lead' },
        { coachId: bad, role: 'assistant' },
      ]);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('invalid_coach');
    }
    expect(await snapshot()).toBe(before);
  });

  it('flags a coach who lost the role or is inactive as active: false in the group', async () => {
    const lead = await caller(['coach']);
    const ex = await caller(['coach']);
    const gone = await caller(['coach'], { status: 'inactive' });
    await db().delete(userRoles).where(eq(userRoles.userId, ex.userId));
    const id = await createGroup({
      coaches: [
        { coach: lead },
        { coach: ex, role: 'assistant' },
        { coach: gone, role: 'assistant' },
      ],
    });
    const management = await caller(['management']);

    const response = await call('GET', `/api/groups/${id}`, management);

    const activeOf = (coachId: string | null) =>
      response.body.coaches.find((c) => c.coachId === coachId)?.active;
    expect(activeOf(lead.coachId)).toBe(true);
    expect(activeOf(ex.coachId)).toBe(false);
    expect(activeOf(gone.coachId)).toBe(false);
  });

  it('keeps an ex-coach who is already on the group when the list is saved back whole', async () => {
    const management = await caller(['management']);
    const lead = await caller(['coach']);
    const ex = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach: lead }, { coach: ex, role: 'assistant' }] });
    await db().delete(userRoles).where(eq(userRoles.userId, ex.userId));

    const response = await put(id, management, [
      { coachId: lead.coachId, role: 'lead' },
      { coachId: ex.coachId, role: 'assistant' },
    ]);

    expect(response.status).toBe(200);
    expect(response.body.coaches.map((c) => [c.coachId, c.active]).sort()).toEqual(
      [
        [lead.coachId, true],
        [ex.coachId, false],
      ].sort(),
    );
    expect(await auditActions(id)).toEqual([]);
  });

  it('removes an ex-coach left out of the list and audits group.coach_remove', async () => {
    const management = await caller(['management']);
    const lead = await caller(['coach']);
    const ex = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach: lead }, { coach: ex, role: 'assistant' }] });
    await db().delete(userRoles).where(eq(userRoles.userId, ex.userId));

    const response = await put(id, management, [{ coachId: lead.coachId, role: 'lead' }]);

    expect(response.status).toBe(200);
    expect(response.body.coaches.map((c) => c.coachId)).toEqual([lead.coachId]);
    expect(await auditActions(id)).toEqual(['group.coach_remove']);
    const [removed] = await auditChanges(id, 'group.coach_remove');
    expect(removed?.['coachId']?.before).toBe(ex.coachId);
  });

  it('still refuses an ex-coach who is not on the group yet with invalid_coach', async () => {
    const management = await caller(['management']);
    const lead = await caller(['coach']);
    const ex = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach: lead }] });
    await db().delete(userRoles).where(eq(userRoles.userId, ex.userId));
    const before = await snapshot();

    const response = await put(id, management, [
      { coachId: lead.coachId, role: 'lead' },
      { coachId: ex.coachId, role: 'assistant' },
    ]);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_coach');
    expect(await snapshot()).toBe(before);
  });

  it('accepts a save whose only lead is an ex-coach already on the group (no lead rule)', async () => {
    const management = await caller(['management']);
    const ex = await caller(['coach']);
    const helper = await caller(['coach']);
    const id = await createGroup({
      coaches: [{ coach: ex }, { coach: helper, role: 'assistant' }],
    });
    await db().delete(userRoles).where(eq(userRoles.userId, ex.userId));

    const response = await put(id, management, [
      { coachId: ex.coachId, role: 'lead' },
      { coachId: helper.coachId, role: 'assistant' },
    ]);

    expect(response.status).toBe(200);
    expect(await auditActions(id)).toEqual([]);
  });

  it('accepts a save that names a new lead in place of the ex-coach lead', async () => {
    const management = await caller(['management']);
    const ex = await caller(['coach']);
    const fresh = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach: ex }] });
    await db().delete(userRoles).where(eq(userRoles.userId, ex.userId));

    const response = await put(id, management, [
      { coachId: ex.coachId, role: 'assistant' },
      { coachId: fresh.coachId, role: 'lead' },
    ]);

    expect(response.status).toBe(200);
    expect(response.body.coaches.map((c) => [c.role, c.active])).toEqual([
      ['lead', true],
      ['assistant', false],
    ]);
  });

  it('answers 400 for a coach listed twice or a role that does not exist', async () => {
    const management = await caller(['management']);
    const coach = await caller(['coach']);
    const id = await createGroup();
    const twice = await put(id, management, [
      { coachId: coach.coachId, role: 'lead' },
      { coachId: coach.coachId, role: 'assistant' },
    ]);
    const odd = await put(id, management, [{ coachId: coach.coachId, role: 'boss' }]);
    expect(twice.status).toBe(400);
    expect(odd.status).toBe(400);
  });

  it('answers 409 group_inactive for a deactivated group', async () => {
    const management = await caller(['management']);
    const coach = await caller(['coach']);
    const id = await createGroup({ active: false });
    const before = await snapshot();
    const response = await put(id, management, [{ coachId: coach.coachId, role: 'lead' }]);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('group_inactive');
    expect(await snapshot()).toBe(before);
  });
});

// Roster

describe('POST /api/groups/:id/members', () => {
  const add = (id: string, who: Caller | null, body: unknown) =>
    call('POST', `/api/groups/${id}/members`, who, body);

  it('answers 401 without a session and changes nothing', async () => {
    const id = await createGroup();
    const athlete = await createAthlete();
    const before = await snapshot();
    expect((await add(id, null, { athleteIds: [athlete] })).status).toBe(401);
    expect(await snapshot()).toBe(before);
  });

  it('answers 403 to a coach of another group and changes nothing', async () => {
    const owner = await caller(['coach']);
    const stranger = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach: owner }] });
    const athlete = await createAthlete();
    const before = await snapshot();

    const response = await add(id, stranger, { athleteIds: [athlete] });

    expect(response.status).toBe(403);
    expect(await snapshot()).toBe(before);
  });

  it('answers 404 to someone with no staff or coach role', async () => {
    const id = await createGroup();
    const athlete = await createAthlete();
    const before = await snapshot();
    expect((await add(id, await caller(), { athleteIds: [athlete] })).status).toBe(404);
    expect(await snapshot()).toBe(before);
  });

  it('opens a membership dated today by default and audits it', async () => {
    const coach = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach }] });
    const athlete = await createAthlete();

    const response = await add(id, coach, { athleteIds: [athlete] });

    expect(response.status).toBe(200);
    expect(response.body.results).toEqual([{ athleteId: athlete, result: 'added' }]);
    const [row] = await membersOf(id, athlete);
    expect(row).toMatchObject({ joinedAt: TODAY, leftAt: null, addedBy: coach.userId });
    expect(await auditActions(id)).toEqual(['group.member_add']);
  });

  it('accepts a backdated joinedAt and the joined day itself', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const past = await createAthlete();
    const today = await createAthlete();

    await add(id, management, { athleteIds: [past], joinedAt: '2026-01-15' });
    await add(id, management, { athleteIds: [today], joinedAt: TODAY });

    expect((await membersOf(id, past))[0]?.joinedAt).toBe('2026-01-15');
    expect((await membersOf(id, today))[0]?.joinedAt).toBe(TODAY);
  });

  it('answers 400 for a joinedAt in the future (Rio Verde day), changing nothing', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete();
    const before = await snapshot();
    const response = await add(id, management, { athleteIds: [athlete], joinedAt: TOMORROW });
    expect(response.status).toBe(400);
    expect(await snapshot()).toBe(before);
  });

  it('answers 400 for an empty or repeated athlete list, a bad id or a bad date', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete();
    for (const body of [
      { athleteIds: [] },
      { athleteIds: [athlete, athlete] },
      { athleteIds: ['nope'] },
      { athleteIds: [athlete], joinedAt: '2026-02-30' },
      { athleteIds: [athlete], joinedAt: 'ontem' },
      {},
    ]) {
      expect((await add(id, management, body)).status).toBe(400);
    }
  });

  it('reports each athlete: added, already_member, athlete_inactive, athlete_not_found', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const fresh = await createAthlete();
    const onLeave = await createAthlete({ status: 'on_leave' });
    const already = await createAthlete();
    const gone = await createAthlete({ status: 'inactive' });
    await addMember(id, already);

    const response = await add(id, management, {
      athleteIds: [fresh, onLeave, already, gone, MISSING_ID],
    });

    expect(response.status).toBe(200);
    expect(response.body.results).toEqual([
      { athleteId: fresh, result: 'added' },
      { athleteId: onLeave, result: 'added' },
      { athleteId: already, result: 'already_member' },
      { athleteId: gone, result: 'athlete_inactive' },
      { athleteId: MISSING_ID, result: 'athlete_not_found' },
    ]);
    expect(await membersOf(id, gone)).toHaveLength(0);
    expect(await membersOf(id, already)).toHaveLength(1);
    expect(await auditActions(id)).toEqual(['group.member_add', 'group.member_add']);
  });

  it('opens a new row when an athlete who left is added again, keeping the old one', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete();
    await addMember(id, athlete, '2026-02-01', '2026-05-01');

    const response = await add(id, management, { athleteIds: [athlete], joinedAt: '2026-09-01' });

    expect(response.body.results).toEqual([{ athleteId: athlete, result: 'added' }]);
    const rows = await membersOf(id, athlete);
    expect(rows.map((r) => [r.joinedAt, r.leftAt])).toEqual([
      ['2026-02-01', '2026-05-01'],
      ['2026-09-01', null],
    ]);
  });

  it('refuses a joinedAt that overlaps an earlier stay with overlaps_history', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete();
    await addMember(id, athlete, '2026-02-01', '2026-05-01');

    const overlapping = await add(id, management, {
      athleteIds: [athlete],
      joinedAt: '2026-04-01',
    });
    const sameDay = await add(id, management, { athleteIds: [athlete], joinedAt: '2026-05-01' });

    expect(overlapping.body.results).toEqual([{ athleteId: athlete, result: 'overlaps_history' }]);
    expect(sameDay.body.results).toEqual([{ athleteId: athlete, result: 'added' }]);
    expect(await membersOf(id, athlete)).toHaveLength(2);
  });

  it('answers 409 group_inactive for a deactivated group and changes nothing', async () => {
    const management = await caller(['management']);
    const id = await createGroup({ active: false });
    const athlete = await createAthlete();
    const before = await snapshot();
    const response = await add(id, management, { athleteIds: [athlete] });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('group_inactive');
    expect(await snapshot()).toBe(before);
  });

  it('answers 404 for an unknown group', async () => {
    const management = await caller(['management']);
    expect((await add(MISSING_ID, management, { athleteIds: [MISSING_ID] })).status).toBe(404);
  });
});

describe('POST /api/groups/:id/members/:athleteId/leave', () => {
  const leave = (id: string, athleteId: string, who: Caller | null, body: unknown = {}) =>
    call('POST', `/api/groups/${id}/members/${athleteId}/leave`, who, body);

  it('answers 401 without a session and changes nothing', async () => {
    const id = await createGroup();
    const athlete = await createAthlete();
    await addMember(id, athlete);
    const before = await snapshot();
    expect((await leave(id, athlete, null)).status).toBe(401);
    expect(await snapshot()).toBe(before);
  });

  it('answers 403 to a coach of another group and changes nothing', async () => {
    const owner = await caller(['coach']);
    const stranger = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach: owner }] });
    const athlete = await createAthlete();
    await addMember(id, athlete);
    const before = await snapshot();

    const response = await leave(id, athlete, stranger);

    expect(response.status).toBe(403);
    expect(await snapshot()).toBe(before);
  });

  it('answers 404 to someone with no staff or coach role', async () => {
    const id = await createGroup();
    const athlete = await createAthlete();
    await addMember(id, athlete);
    const before = await snapshot();
    expect((await leave(id, athlete, await caller())).status).toBe(404);
    expect(await snapshot()).toBe(before);
  });

  it('closes the open membership today by default and audits it', async () => {
    const coach = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach }] });
    const athlete = await createAthlete();
    await addMember(id, athlete, '2026-03-01');

    const response = await leave(id, athlete, coach);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ athleteId: athlete, joinedAt: '2026-03-01', leftAt: TODAY });
    expect((await membersOf(id, athlete))[0]?.leftAt).toBe(TODAY);
    expect(await auditActions(id)).toEqual(['group.member_remove']);
  });

  it('answers 400 left_in_future when leftAt is after today, changing nothing', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete();
    await addMember(id, athlete, '2026-03-01');
    const before = await snapshot();

    const response = await leave(id, athlete, management, { leftAt: TOMORROW });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('left_in_future');
    expect(response.body.error.message).toBe('A data de saída não pode estar no futuro.');
    expect(await snapshot()).toBe(before);
  });

  it('accepts a given leftAt', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete();
    await addMember(id, athlete, '2026-03-01');
    const response = await leave(id, athlete, management, { leftAt: '2026-06-30' });
    expect(response.body.leftAt).toBe('2026-06-30');
  });

  it('answers 400 invalid_left_date when leftAt is before joinedAt, changing nothing', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete();
    await addMember(id, athlete, YESTERDAY);
    const before = await snapshot();

    const earlier = await leave(id, athlete, management, { leftAt: '2026-01-01' });

    expect(earlier.status).toBe(400);
    expect(earlier.body.error.code).toBe('invalid_left_date');
    expect(await snapshot()).toBe(before);
  });

  it('deletes the stay of an athlete added today and removed today, as an undo', async () => {
    const coach = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach }] });
    const athlete = await createAthlete();
    await addMember(id, athlete, TODAY);

    const response = await leave(id, athlete, coach);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ athleteId: athlete, joinedAt: TODAY, leftAt: TODAY });
    expect(await membersOf(id, athlete)).toHaveLength(0);
    expect(await auditActions(id)).toEqual(['group.member_remove']);
    const [entry] = await auditChanges(id, 'group.member_remove');
    expect(entry?.['athleteId']?.after).toBe(athlete);
    expect(entry?.['joinedAt']?.after).toBe(TODAY);
    expect(entry?.['undone']?.after).toBe(true);
  });

  it('deletes the stay when a given leftAt equals the day it started', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete();
    await addMember(id, athlete, YESTERDAY);

    const response = await leave(id, athlete, management, { leftAt: YESTERDAY });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ athleteId: athlete, joinedAt: YESTERDAY, leftAt: YESTERDAY });
    expect(await membersOf(id, athlete)).toHaveLength(0);
  });

  it('closes, not deletes, a stay that lasted longer, and records no undo', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete();
    await addMember(id, athlete, YESTERDAY);

    await leave(id, athlete, management);

    const rows = await membersOf(id, athlete);
    expect(rows.map((row) => [row.joinedAt, row.leftAt])).toEqual([[YESTERDAY, TODAY]]);
    const [entry] = await auditChanges(id, 'group.member_remove');
    expect(entry?.['undone']).toBeUndefined();
  });

  it('lets the athlete be added again after an undo, and leaves no row in the history', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete({ fullName: 'Desfeito Hist' });
    await call('POST', `/api/groups/${id}/members`, management, { athleteIds: [athlete] });
    await leave(id, athlete, management);

    const history = await call('GET', `/api/groups/${id}/members?history=true`, management);
    expect(history.body.members).toEqual([]);

    const again = await call('POST', `/api/groups/${id}/members`, management, {
      athleteIds: [athlete],
    });
    expect(again.body.results).toEqual([{ athleteId: athlete, result: 'added' }]);
    const rows = await membersOf(id, athlete);
    expect(rows.map((row) => [row.joinedAt, row.leftAt])).toEqual([[TODAY, null]]);
    const roster = await call('GET', `/api/groups/${id}/members`, management);
    expect(roster.body.members.map((m) => m.athleteId)).toEqual([athlete]);
  });

  it('answers 400 for a malformed leftAt or athlete id', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete();
    await addMember(id, athlete);
    expect((await leave(id, athlete, management, { leftAt: '31/12/2026' })).status).toBe(400);
    expect((await leave(id, 'nope', management)).status).toBe(400);
  });

  it('answers 404 member_not_found for someone who is not a current member', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const outsider = await createAthlete();
    const gone = await createAthlete();
    await addMember(id, gone, '2026-02-01', '2026-03-01');
    const before = await snapshot();

    const first = await leave(id, outsider, management);
    const second = await leave(id, gone, management);

    expect(first.status).toBe(404);
    expect(first.body.error.code).toBe('member_not_found');
    expect(second.status).toBe(404);
    expect(await snapshot()).toBe(before);
  });

  it('answers 409 group_inactive for a deactivated group', async () => {
    const management = await caller(['management']);
    const id = await createGroup({ active: false });
    const athlete = await createAthlete();
    await addMember(id, athlete);
    const before = await snapshot();
    const response = await leave(id, athlete, management);
    expect(response.status).toBe(409);
    expect(await snapshot()).toBe(before);
  });
});

describe('GET /api/groups/:id/members', () => {
  it('answers 401 without a session and 404 to someone with no staff or coach role', async () => {
    const id = await createGroup();
    expect((await call('GET', `/api/groups/${id}/members`, null)).status).toBe(401);
    expect((await call('GET', `/api/groups/${id}/members`, await caller())).status).toBe(404);
  });

  it('answers 400 for a malformed date and for date together with history', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    expect((await call('GET', `/api/groups/${id}/members?date=amanha`, management)).status).toBe(
      400,
    );
    expect(
      (await call('GET', `/api/groups/${id}/members?date=${TODAY}&history=true`, management))
        .status,
    ).toBe(400);
  });

  it('answers who is in on a date: before joining, on the joined day, on the left day', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete();
    await addMember(id, athlete, '2026-03-10', '2026-06-20');
    const on = async (date: string) =>
      (await call('GET', `/api/groups/${id}/members?date=${date}`, management)).body.members.map(
        (m: { athleteId: string }) => m.athleteId,
      );

    expect(await on('2026-03-09')).toEqual([]);
    expect(await on('2026-03-10')).toEqual([athlete]);
    expect(await on('2026-06-19')).toEqual([athlete]);
    expect(await on('2026-06-20')).toEqual([]);
    expect(await on('2026-12-01')).toEqual([]);
  });

  it("defaults to today's date in Rio Verde", async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const joinsToday = await createAthlete();
    const joinsTomorrow = await createAthlete();
    const leavesToday = await createAthlete();
    await addMember(id, joinsToday, TODAY);
    await addMember(id, joinsTomorrow, TOMORROW);
    await addMember(id, leavesToday, '2026-01-01', TODAY);

    const response = await call('GET', `/api/groups/${id}/members`, management);

    expect(response.body.members.map((m: { athleteId: string }) => m.athleteId)).toEqual([
      joinsToday,
    ]);
  });

  it('lists every stay with ?history=true, ordered by name then joined date, including the re-added', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const ana = await createAthlete({ fullName: 'Ana Hist' });
    const bruno = await createAthlete({ fullName: 'Bruno Hist' });
    await addMember(id, ana, '2026-02-01', '2026-04-01');
    await addMember(id, ana, '2026-08-01');
    await addMember(id, bruno, '2026-03-01');

    const response = await call('GET', `/api/groups/${id}/members?history=true`, management);

    expect(
      response.body.members.map(
        (m: { fullName: string; joinedAt: string; leftAt: string | null }) => [
          m.fullName,
          m.joinedAt,
          m.leftAt,
        ],
      ),
    ).toEqual([
      ['Ana Hist', '2026-02-01', '2026-04-01'],
      ['Ana Hist', '2026-08-01', null],
      ['Bruno Hist', '2026-03-01', null],
    ]);
  });

  it('returns name, computed category, level and status, and no CPF, contact or health data', async () => {
    const coach = await caller(['coach']);
    const id = await createGroup();
    const athlete = await createAthlete({ fullName: 'Carlos Pista', level: 'Avançado' });
    await addMember(id, athlete);

    const response = await call('GET', `/api/groups/${id}/members`, coach);

    expect(response.status).toBe(200);
    expect(response.body.members).toEqual([
      {
        athleteId: athlete,
        fullName: 'Carlos Pista',
        category: { id: categoryIds['Sub-14'], name: 'Sub-14' },
        technicalLevel: { id: levelIds['Avançado'], name: 'Avançado' },
        status: 'active',
        joinedAt: '2026-03-01',
        leftAt: null,
      },
    ]);
    const text = JSON.stringify(response.body);
    expect(text).not.toContain('segredo@example.org');
    expect(text).not.toContain('amendoim');
    expect(text).not.toMatch(/cpf|bloodType|allergies/i);
  });

  it('gives a null category for an athlete with no birth date', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const athlete = await createAthlete({ birthDate: null });
    await addMember(id, athlete);
    const response = await call('GET', `/api/groups/${id}/members`, management);
    expect(response.body.members[0]?.category).toBeNull();
  });
});

// Suggestions

describe('GET /api/groups/:id/suggestions', () => {
  it('answers 401 without a session and 404 to someone with no staff or coach role', async () => {
    const id = await createGroup();
    expect((await call('GET', `/api/groups/${id}/suggestions`, null)).status).toBe(401);
    expect((await call('GET', `/api/groups/${id}/suggestions`, await caller())).status).toBe(404);
  });

  it('answers 404 for an unknown group', async () => {
    const management = await caller(['management']);
    expect((await call('GET', `/api/groups/${MISSING_ID}/suggestions`, management)).status).toBe(
      404,
    );
  });

  it('matches category, level and a modality, ignoring athletes that miss any hint', async () => {
    const management = await caller(['management']);
    const id = await createGroup({
      level: 'Iniciante',
      category: 'Sub-14',
      modalities: ['Saltos'],
    });
    const fit = await createAthlete({
      fullName: 'Fit Sug',
      level: 'Iniciante',
      modalities: ['Saltos'],
    });
    await createAthlete({
      fullName: 'Level errado',
      level: 'Avançado',
      modalities: ['Saltos'],
    });
    await createAthlete({
      fullName: 'Categoria errada',
      birthDate: '2011-04-10',
      level: 'Iniciante',
      modalities: ['Saltos'],
    });
    await createAthlete({
      fullName: 'Modalidade errada',
      level: 'Iniciante',
      modalities: ['Corridas'],
    });
    await createAthlete({
      fullName: 'Sem data',
      birthDate: null,
      level: 'Iniciante',
      modalities: ['Saltos'],
    });

    const response = await call('GET', `/api/groups/${id}/suggestions`, management);

    expect(response.status).toBe(200);
    expect(response.body.athletes).toEqual([
      {
        athleteId: fit,
        fullName: 'Fit Sug',
        category: { id: categoryIds['Sub-14'], name: 'Sub-14' },
        technicalLevel: { id: levelIds['Iniciante'], name: 'Iniciante' },
      },
    ]);
  });

  it('ignores a modality that ended and counts a child of a recommended parent modality', async () => {
    const management = await caller(['management']);
    const id = await createGroup({ category: 'Sub-16', modalities: ['Corridas'] });
    const child = await createAthlete({
      fullName: 'Filho Corrida',
      birthDate: '2011-02-02',
      modalities: ['100 metros'],
    });
    const ended = await createAthlete({
      fullName: 'Encerrada',
      birthDate: '2011-02-02',
      modalities: ['Corridas'],
    });
    await db()
      .update(athleteModalities)
      .set({ endedAt: '2026-05-01' })
      .where(eq(athleteModalities.athleteId, ended));

    const response = await call('GET', `/api/groups/${id}/suggestions`, management);

    expect(response.body.athletes.map((a: { athleteId: string }) => a.athleteId)).toEqual([child]);
  });

  it('ignores every hint left empty: a group with no hints suggests active athletes by name', async () => {
    const management = await caller(['management']);
    const id = await createGroup();
    const a = await createAthlete({ fullName: 'AAA Aberta', birthDate: null });
    const b = await createAthlete({ fullName: 'AAB Aberta', level: 'Avançado' });

    const response = await call('GET', `/api/groups/${id}/suggestions`, management);

    const ids = response.body.athletes.map((x: { athleteId: string }) => x.athleteId);
    expect(ids.slice(0, 2)).toEqual([a, b]);
  });

  it('applies only the hints that are set', async () => {
    const management = await caller(['management']);
    const [solo] = await db()
      .insert(technicalLevels)
      .values({ name: 'Nível solo', position: 60 })
      .returning();
    const [other] = await db()
      .insert(technicalLevels)
      .values({ name: 'Nível outro', position: 61 })
      .returning();
    const [group] = await db()
      .insert(groups)
      .values({ name: 'Só nível', recommendedLevelId: solo!.id })
      .returning();
    const match = await createAthlete({ fullName: 'Só nível ok', birthDate: '2009-01-01' });
    const different = await createAthlete({ fullName: 'Só nível outro' });
    await db().update(athletes).set({ technicalLevelId: solo!.id }).where(eq(athletes.id, match));
    await db()
      .update(athletes)
      .set({ technicalLevelId: other!.id })
      .where(eq(athletes.id, different));

    const response = await call('GET', `/api/groups/${group!.id}/suggestions`, management);

    expect(response.body.athletes.map((x: { athleteId: string }) => x.athleteId)).toEqual([match]);
  });

  it('excludes current members but offers someone who left', async () => {
    const management = await caller(['management']);
    const id = await createGroup({ level: 'Iniciante' });
    const member = await createAthlete({ fullName: 'Membro Atual', level: 'Iniciante' });
    const former = await createAthlete({ fullName: 'Ex Membro', level: 'Iniciante' });
    await addMember(id, member);
    await addMember(id, former, '2026-01-01', '2026-02-01');

    const response = await call('GET', `/api/groups/${id}/suggestions`, management);

    const ids = response.body.athletes.map((x: { athleteId: string }) => x.athleteId);
    expect(ids).not.toContain(member);
    expect(ids).toContain(former);
  });

  it('suggests only active athletes, not on-leave or inactive ones', async () => {
    const management = await caller(['management']);
    const id = await createGroup({ level: 'Iniciante', category: 'Sub-16' });
    const onLeave = await createAthlete({
      birthDate: '2011-01-01',
      level: 'Iniciante',
      status: 'on_leave',
    });
    const inactive = await createAthlete({
      birthDate: '2011-01-01',
      level: 'Iniciante',
      status: 'inactive',
    });

    const response = await call('GET', `/api/groups/${id}/suggestions`, management);

    const ids = response.body.athletes.map((x: { athleteId: string }) => x.athleteId);
    expect(ids).not.toContain(onLeave);
    expect(ids).not.toContain(inactive);
  });

  it('returns at most 50, ordered by name', async () => {
    const management = await caller(['management']);
    const [extra] = await db()
      .insert(technicalLevels)
      .values({ name: 'Nível lotado', position: 50 })
      .returning();
    const [lot] = await db()
      .insert(groups)
      .values({ name: 'Lotado', recommendedLevelId: extra!.id })
      .returning();
    for (let index = 0; index < 52; index++) {
      const [person] = await db()
        .insert(people)
        .values({ fullName: `Lote ${String(index).padStart(2, '0')}`, birthDate: '2013-01-01' })
        .returning({ id: people.id });
      await db().insert(athletes).values({
        personId: person!.id,
        registrationNumber: registration++,
        technicalLevelId: extra!.id,
        enrolledAt: '2026-02-01',
      });
    }

    const response = await call('GET', `/api/groups/${lot!.id}/suggestions`, management);

    expect(response.body.athletes).toHaveLength(50);
    const names = response.body.athletes.map((a: { fullName: string }) => a.fullName);
    expect(names).toEqual([...names].sort());
    expect(names[0]).toBe('Lote 00');
  });

  it('suggests nobody for a recommended category that is inactive', async () => {
    const management = await caller(['management']);
    const [retired] = await db()
      .insert(categories)
      .values({ name: 'Antiga', ageMin: 12, ageMax: 13, position: 90, active: false })
      .returning();
    const [group] = await db()
      .insert(groups)
      .values({ name: 'Categoria antiga', recommendedCategoryId: retired!.id })
      .returning();
    await createAthlete({ birthDate: '2013-04-10' });
    const response = await call('GET', `/api/groups/${group!.id}/suggestions`, management);
    expect(response.body.athletes).toEqual([]);
  });
});

// The lead/assistant rule, from the user's side

describe('group coaches and who may do what', () => {
  it('lets a new coach added by management start managing the roster at once', async () => {
    const management = await caller(['management']);
    const newcomer = await caller(['coach']);
    const lead = await caller(['coach']);
    const id = await createGroup();
    const athlete = await createAthlete();
    expect(
      (await call('POST', `/api/groups/${id}/members`, newcomer, { athleteIds: [athlete] })).status,
    ).toBe(403);

    await call('PUT', `/api/groups/${id}/coaches`, management, {
      coaches: [
        { coachId: lead.coachId, role: 'lead' },
        { coachId: newcomer.coachId, role: 'assistant' },
      ],
    });

    expect(
      (await call('POST', `/api/groups/${id}/members`, newcomer, { athleteIds: [athlete] })).status,
    ).toBe(200);
    // Lead and assistant are equal (DEV-181): the newcomer also deactivates the group.
    expect((await call('POST', `/api/groups/${id}/deactivate`, newcomer)).status).toBe(200);
  });

  it('stops an ex-coach, who keeps old group rows, from editing the group', async () => {
    const exCoach = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach: exCoach }] });
    await db().delete(userRoles).where(eq(userRoles.userId, exCoach.userId));
    const before = await snapshot();
    expect((await call('PATCH', `/api/groups/${id}`, exCoach, { name: 'X' })).status).toBe(404);
    expect(await snapshot()).toBe(before);
    // The user and the coach row stay (M5-D4).
    const [row] = await db().select().from(users).where(eq(users.id, exCoach.userId));
    expect(row).toBeDefined();
  });
});

// "Assume the group" (DEV-181)

describe('POST /api/groups/:id/assume', () => {
  const assume = (id: string, who: Caller | null) =>
    call('POST', `/api/groups/${id}/assume`, who, {});

  it('answers 401 without a session and changes nothing', async () => {
    const id = await createGroup();
    const before = await snapshot();
    expect((await assume(id, null)).status).toBe(401);
    expect(await snapshot()).toBe(before);
  });

  it('adds a coach from outside the group, who gains access, without touching the others', async () => {
    const lead = await caller(['coach']);
    const assistant = await caller(['coach']);
    const newcomer = await caller(['coach']);
    const id = await createGroup({
      coaches: [{ coach: lead }, { coach: assistant, role: 'assistant' }],
    });
    const athlete = await createAthlete();
    await addMember(id, athlete);
    expect((await call('GET', `/api/athletes/${athlete}`, newcomer)).status).toBe(404);
    expect((await call('PATCH', `/api/groups/${id}`, newcomer, { name: 'Antes' })).status).toBe(
      403,
    );

    const response = await assume(id, newcomer);

    expect(response.status).toBe(200);
    expect(response.body.coaches.map((c) => c.coachId).sort()).toEqual(
      [lead.coachId, assistant.coachId, newcomer.coachId].sort(),
    );
    const roles = Object.fromEntries(response.body.coaches.map((c) => [c.coachId, c.role]));
    expect(roles[lead.coachId!]).toBe('lead');
    expect(roles[assistant.coachId!]).toBe('assistant');
    expect(await auditActions(id)).toEqual(['group.coach_add']);
    const [added] = await auditChanges(id, 'group.coach_add');
    expect(added?.['coachId']?.after).toBe(newcomer.coachId);
    expect((await call('GET', `/api/athletes/${athlete}`, newcomer)).status).toBe(200);
    expect((await call('PATCH', `/api/groups/${id}`, newcomer, { name: 'Depois' })).status).toBe(
      200,
    );
  });

  it('lets a coach assume a group with no coach', async () => {
    const coach = await caller(['coach']);
    const id = await createGroup();
    const response = await assume(id, coach);
    expect(response.status).toBe(200);
    expect(response.body.coaches.map((c) => c.coachId)).toEqual([coach.coachId]);
  });

  it('answers 200 and changes nothing when the caller already coaches the group', async () => {
    const coach = await caller(['coach']);
    const id = await createGroup({ coaches: [{ coach, role: 'assistant' }] });
    const before = await snapshot();

    const response = await assume(id, coach);

    expect(response.status).toBe(200);
    expect(response.body.coaches.map((c) => [c.coachId, c.role])).toEqual([
      [coach.coachId, 'assistant'],
    ]);
    expect(await snapshot()).toBe(before);
  });

  it('answers 403 to management and admin without the coach role, changing nothing', async () => {
    const id = await createGroup();
    const before = await snapshot();
    for (const who of [await caller(['management']), await caller(['admin'])]) {
      const response = await assume(id, who);
      expect(response.status).toBe(403);
    }
    expect(await snapshot()).toBe(before);
  });

  it('answers 404 to an athlete, a user with no role and an ex-coach, changing nothing', async () => {
    const exCoach = await caller(['coach']);
    await db().delete(userRoles).where(eq(userRoles.userId, exCoach.userId));
    const athleteUser = await caller();
    await createAthleteFor(athleteUser.personId);
    const id = await createGroup();
    const before = await snapshot();

    for (const who of [athleteUser, await caller(), exCoach]) {
      expect((await assume(id, who)).status).toBe(404);
    }
    expect(await snapshot()).toBe(before);
  });

  it('answers 409 group_inactive for a deactivated group, changing nothing', async () => {
    const coach = await caller(['coach']);
    const id = await createGroup({ active: false });
    const before = await snapshot();

    const response = await assume(id, coach);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('group_inactive');
    expect(await snapshot()).toBe(before);
  });

  it('answers 409 coach_profile_missing for a coach without a coach profile, changing nothing', async () => {
    const coach = await caller(['coach']);
    await db().delete(coaches).where(eq(coaches.userId, coach.userId));
    const id = await createGroup();
    const before = await snapshot();
    const profilesBefore = await db().select().from(coaches);

    const response = await assume(id, coach);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('coach_profile_missing');
    expect(await snapshot()).toBe(before);
    expect(await db().select().from(coaches)).toEqual(profilesBefore);
  });

  it('answers 404 for an unknown group and 400 for a malformed id', async () => {
    const coach = await caller(['coach']);
    expect((await assume(MISSING_ID, coach)).status).toBe(404);
    expect((await assume('not-a-uuid', coach)).status).toBe(400);
  });
});

/** An athlete record for an existing person (a user who is an athlete). */
async function createAthleteFor(personId: string): Promise<string> {
  const [athlete] = await db()
    .insert(athletes)
    .values({ personId, registrationNumber: registration++, enrolledAt: '2026-02-01' })
    .returning({ id: athletes.id });
  return athlete!.id;
}

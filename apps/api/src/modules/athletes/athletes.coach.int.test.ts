import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StoredRole } from '@escolinha/shared';
import { asc, count, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nextCpf } from '../../../test/helpers/enrollment-forms.js';
import { fixtures, multipartForm, type FormPart } from '../../../test/helpers/files.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteDocuments,
  athleteGuardians,
  athleteLevelHistory,
  athleteModalities,
  athletes,
  athleteSocioeconomic,
  auditLogs,
  categories,
  coaches,
  documentTypes,
  emailOutbox,
  files,
  groupCoaches,
  groupMembers,
  groups,
  modalities,
  people,
  technicalLevels,
  trainingAssignments,
  trainings,
  userRoles,
  users,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';
import { seedCatalogDefaults } from '../catalogs/catalogs.seed.js';

/**
 * Coach access to athletes (M5-5, M5-D1, M5-D2): the picker, and the coach projection of the
 * list, profile, health and guardians for the athletes a coach coaches. Coached athletes come
 * from rows inserted here (group memberships and individual assignments), as `actor.derived`
 * loads them per request. Every other athlete is 404 to a coach; every write stays refused.
 */

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';

// 15:00 UTC is 12:00 in Rio Verde: the same calendar day.
const NOW = new Date('2026-12-01T15:00:00Z');
const TODAY = '2026-12-01';
const YESTERDAY = '2026-11-30';

/** Values only the full projection holds: none may reach a coach. */
const ATHLETE_RG = 'RG-rastreado-4455';
const ATHLETE_EMAIL = 'atleta-rastreado@example.org';
const GUARDIAN_EMAIL = 'responsavel-rastreado@example.org';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;

const db = () => connection.db;

let catalog: {
  sub16: string;
  sub14: string;
  beginner: string;
  advanced: string;
  running: string;
  sprint: string;
  field: string;
  documentType: string;
};

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  await seedCatalogDefaults(connection.db);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-athletes-coach-'));
  app = await buildApp({
    config: testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir }),
    db: connection.db,
    now: () => NOW,
  });
  const byName = async (table: typeof categories | typeof technicalLevels, name: string) => {
    const [row] = await db()
      .select({ id: table.id })
      .from(table as typeof categories)
      .where(eq((table as typeof categories).name, name));
    return row!.id;
  };
  const modality = async (name: string) => {
    const [row] = await db()
      .select({ id: modalities.id })
      .from(modalities)
      .where(eq(modalities.name, name));
    return row!.id;
  };
  catalog = {
    sub16: await byName(categories, 'Sub-16'),
    sub14: await byName(categories, 'Sub-14'),
    beginner: await byName(technicalLevels, 'Iniciante'),
    advanced: await byName(technicalLevels, 'Avançado'),
    running: await modality('Corrida'),
    sprint: await modality('Velocidade'),
    field: await modality('Campo'),
    documentType: (await db().select({ id: documentTypes.id }).from(documentTypes).limit(1))[0]!.id,
  };
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

// Callers and fixtures

interface Caller {
  userId: string;
  personId: string;
  cookie: string;
}

let counter = 0;

async function sessionFor(userId: string): Promise<string> {
  return (await createSession(db(), userId, { ip: null, userAgent: null })).token;
}

async function caller(roles: StoredRole[] = []): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `treinador-atletas-${counter++}@example.org`,
    password: PASSWORD,
    roles,
  });
  return { userId: user.id, personId: user.personId, cookie: await sessionFor(user.id) };
}

async function coach(): Promise<Caller & { coachId: string }> {
  const user = await caller(['coach']);
  const [row] = await db()
    .select({ id: coaches.id })
    .from(coaches)
    .where(eq(coaches.userId, user.userId));
  return { ...user, coachId: row!.id };
}

interface TestAthlete {
  id: string;
  personId: string;
  cpf: string;
  registrationNumber: number;
}

let registrationCounter = 8100;

async function createAthlete(
  options: {
    fullName?: string;
    status?: 'active' | 'on_leave' | 'inactive';
    birthDate?: string;
    levelId?: string | null;
    modalityIds?: string[];
    personId?: string;
  } = {},
): Promise<TestAthlete> {
  const cpf = nextCpf();
  const personValues = {
    fullName: options.fullName ?? `Atleta Treinado ${counter++}`,
    cpf,
    rg: ATHLETE_RG,
    birthDate: options.birthDate ?? '2012-05-10',
    sex: 'female' as const,
    phone: '64988881111',
    contactEmail: ATHLETE_EMAIL,
    addressZip: '75900000',
    addressStreet: 'Rua Rastreada',
    addressNumber: '10',
    addressDistrict: 'Centro',
    addressCity: 'Rio Verde',
    addressState: 'GO',
  };
  let personId = options.personId;
  if (personId) {
    await db().update(people).set(personValues).where(eq(people.id, personId));
  } else {
    const [person] = await db().insert(people).values(personValues).returning({ id: people.id });
    personId = person!.id;
  }
  const registrationNumber = registrationCounter++;
  const [athlete] = await db()
    .insert(athletes)
    .values({
      personId,
      registrationNumber,
      schoolName: 'Escola Rastreada',
      schoolGrade: '8º ano',
      shirtSize: 'M',
      shortsSize: 'M',
      shoeSize: 37,
      bloodType: 'O+',
      allergies: 'Camarão',
      medicalNotes: 'Asma leve',
      emergencyContactName: 'Ana',
      emergencyContactPhone: '64977776666',
      imageConsent: true,
      technicalLevelId: options.levelId === undefined ? catalog.beginner : options.levelId,
      status: options.status ?? 'active',
      enrolledAt: '2026-02-01',
    })
    .returning({ id: athletes.id });
  for (const modalityId of options.modalityIds ?? [catalog.sprint]) {
    await db()
      .insert(athleteModalities)
      .values({ athleteId: athlete!.id, modalityId, startedAt: '2026-02-01' });
  }
  return { id: athlete!.id, personId, cpf, registrationNumber };
}

/** A guardian person with CPF, email and a login, linked to the athlete. */
async function linkGuardian(athlete: TestAthlete): Promise<Caller> {
  const guardian = await caller();
  await db()
    .update(people)
    .set({
      fullName: 'Mãe Rastreada',
      cpf: nextCpf(),
      phone: '64999990000',
      contactEmail: GUARDIAN_EMAIL,
    })
    .where(eq(people.id, guardian.personId));
  await db().insert(athleteGuardians).values({
    athleteId: athlete.id,
    guardianPersonId: guardian.personId,
    relationship: 'mother',
    isPrimary: true,
  });
  return guardian;
}

async function group(coachId: string, active = true): Promise<string> {
  const [row] = await db()
    .insert(groups)
    .values({ name: `Grupo ${counter++}`, active })
    .returning({ id: groups.id });
  await db().insert(groupCoaches).values({ groupId: row!.id, coachId, role: 'lead' });
  return row!.id;
}

async function member(groupId: string, athleteId: string, leftAt: string | null = null) {
  await db().insert(groupMembers).values({ groupId, athleteId, joinedAt: '2026-03-01', leftAt });
}

/** The athlete becomes a current member of a fresh group the coach leads. */
async function coachThrough(trainer: { coachId: string }, athlete: TestAthlete): Promise<void> {
  await member(await group(trainer.coachId), athlete.id);
}

async function individualAssignment(
  trainer: Caller & { coachId: string },
  athleteId: string,
  date: string,
): Promise<void> {
  const [training] = await db()
    .insert(trainings)
    .values({ coachId: trainer.coachId, title: `Treino ${counter++}`, mode: 'prescribed' })
    .returning({ id: trainings.id });
  await db()
    .insert(trainingAssignments)
    .values({ trainingId: training!.id, athleteId, date, createdBy: trainer.userId });
}

async function call(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  who: Caller | null,
  body?: unknown,
) {
  return app.inject({
    method,
    url,
    headers: {
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
    },
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
}

async function multipart(url: string, who: Caller, method: 'PUT' | 'POST', parts: FormPart[]) {
  const form = multipartForm(parts);
  return app.inject({
    method,
    url,
    payload: form.payload,
    headers: { ...form.headers, cookie: `${COOKIE}=${who.cookie}`, origin: TEST_APP_URL },
  });
}

const sortedKeys = (value: object) => Object.keys(value).sort();

/** The serialized body never carries a value only the full projection holds. */
function expectNoFullOnlyValue(raw: string, athlete: TestAthlete) {
  expect(raw).not.toContain(athlete.cpf);
  expect(raw).not.toContain(ATHLETE_RG);
  expect(raw).not.toContain(ATHLETE_EMAIL);
  expect(raw).not.toContain(GUARDIAN_EMAIL);
  expect(raw).not.toContain('Rua Rastreada');
  expect(raw).not.toContain('Escola Rastreada');
}

const PICKER_ROW_KEYS = ['category', 'fullName', 'id', 'modalities', 'technicalLevel'];
const COACH_LIST_ROW_KEYS = [
  'category',
  'fullName',
  'hasPhoto',
  'id',
  'modalities',
  'status',
  'technicalLevel',
];
const COACH_PROFILE_KEYS = [
  'birthDate',
  'category',
  'fullName',
  'hasPhoto',
  'id',
  'modalities',
  'phone',
  'sex',
  'status',
  'technicalLevel',
  'view',
];
const COACH_GUARDIAN_KEYS = ['fullName', 'personId', 'phone', 'relationship'];
const HEALTH_KEYS = [
  'allergies',
  'bloodType',
  'emergencyContactName',
  'emergencyContactPhone',
  'medicalNotes',
];

// The picker (M5-D2)

describe('GET /athletes/picker', () => {
  it('lists active and on-leave athletes with exactly name, category, level and modalities', async () => {
    const token = `Picker${counter++}`;
    const active = await createAthlete({ fullName: `${token} Ana` });
    const onLeave = await createAthlete({ fullName: `${token} Bia`, status: 'on_leave' });
    await createAthlete({ fullName: `${token} Carla`, status: 'inactive' });
    const trainer = await coach();

    const response = await call('GET', `/api/athletes/picker?search=${token}`, trainer);

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      athletes: Record<string, unknown>[];
      page: number;
      pageSize: number;
      total: number;
    }>();
    expect(sortedKeys(body)).toEqual(['athletes', 'page', 'pageSize', 'total']);
    expect(body.total).toBe(2);
    expect(body.athletes.map((row) => row.id)).toEqual([active.id, onLeave.id]);
    for (const row of body.athletes) {
      expect(sortedKeys(row)).toEqual(PICKER_ROW_KEYS);
      expect(row.category).toEqual({ id: catalog.sub16, name: 'Sub-16' });
      expect(row.technicalLevel).toEqual({ id: catalog.beginner, name: 'Iniciante' });
      expect(row.modalities).toEqual([{ id: catalog.sprint, name: 'Velocidade' }]);
    }
    expectNoFullOnlyValue(response.body, active);
  });

  it('gives management the same slim projection', async () => {
    const token = `Picker${counter++}`;
    await createAthlete({ fullName: `${token} Ana` });
    const management = await caller(['management']);

    const response = await call('GET', `/api/athletes/picker?search=${token}`, management);

    expect(response.statusCode).toBe(200);
    const [row] = response.json<{ athletes: Record<string, unknown>[] }>().athletes;
    expect(sortedKeys(row!)).toEqual(PICKER_ROW_KEYS);
  });

  it('searches by name only, never by CPF or registration number', async () => {
    const athlete = await createAthlete({ fullName: `Busca Picker ${counter++}` });
    const trainer = await coach();

    for (const search of [athlete.cpf, athlete.cpf.slice(0, 6), `#${athlete.registrationNumber}`]) {
      const response = await call(
        'GET',
        `/api/athletes/picker?search=${encodeURIComponent(search)}`,
        trainer,
      );
      expect(response.statusCode).toBe(200);
      expect(response.json<{ total: number }>().total).toBe(0);
    }
  });

  it('filters by category, level and modality (a parent modality matches its children)', async () => {
    const token = `Picker${counter++}`;
    const sub16Sprint = await createAthlete({ fullName: `${token} A` });
    const sub14Field = await createAthlete({
      fullName: `${token} B`,
      birthDate: '2013-03-01',
      levelId: catalog.advanced,
      modalityIds: [catalog.field],
    });
    const trainer = await coach();
    const ids = async (filter: string) =>
      (await call('GET', `/api/athletes/picker?search=${token}&${filter}`, trainer))
        .json<{ athletes: { id: string }[] }>()
        .athletes.map((row) => row.id);

    expect(await ids(`categoryId=${catalog.sub14}`)).toEqual([sub14Field.id]);
    expect(await ids(`technicalLevelId=${catalog.beginner}`)).toEqual([sub16Sprint.id]);
    expect(await ids(`modalityId=${catalog.running}`)).toEqual([sub16Sprint.id]);
    expect(await ids(`modalityId=${catalog.field}`)).toEqual([sub14Field.id]);
  });

  it('pages the results', async () => {
    const token = `Picker${counter++}`;
    await createAthlete({ fullName: `${token} A` });
    const second = await createAthlete({ fullName: `${token} B` });
    await createAthlete({ fullName: `${token} C` });
    const trainer = await coach();

    const response = await call(
      'GET',
      `/api/athletes/picker?search=${token}&page=2&pageSize=1`,
      trainer,
    );

    expect(response.json()).toMatchObject({ page: 2, pageSize: 1, total: 3 });
    expect(response.json<{ athletes: { id: string }[] }>().athletes.map((row) => row.id)).toEqual([
      second.id,
    ]);
  });

  it('answers 401 without a session and 403 to a guardian, an athlete or no role', async () => {
    expect((await call('GET', '/api/athletes/picker', null)).statusCode).toBe(401);
    const self = await caller();
    const athlete = await createAthlete({ personId: self.personId });
    const guardian = await linkGuardian(athlete);
    for (const who of [self, guardian, await caller()]) {
      const response = await call('GET', '/api/athletes/picker', who);
      expect(response.statusCode).toBe(403);
    }
  });

  it('answers 400 to an invalid page size', async () => {
    const response = await call('GET', '/api/athletes/picker?pageSize=500', await coach());
    expect(response.statusCode).toBe(400);
  });
});

// The list for a coach

describe('GET /athletes for a coach', () => {
  it('lists only the coached athletes, in the coach projection', async () => {
    const trainer = await coach();
    const inGroup = await createAthlete({ fullName: `Lista Coach ${counter++} A` });
    const individual = await createAthlete({ fullName: `Lista Coach ${counter++} B` });
    await coachThrough(trainer, inGroup);
    await individualAssignment(trainer, individual.id, TODAY);
    await createAthlete();
    const groupId = await group(trainer.coachId);
    await member(groupId, (await createAthlete()).id, YESTERDAY);
    const otherCoach = await coach();
    await coachThrough(otherCoach, await createAthlete());

    const response = await call('GET', '/api/athletes', trainer);

    expect(response.statusCode).toBe(200);
    const body = response.json<{ view: string; athletes: Record<string, unknown>[] }>();
    expect(sortedKeys(body)).toEqual(['athletes', 'page', 'pageSize', 'total', 'view']);
    expect(body.view).toBe('coach');
    expect(body).toMatchObject({ total: 2, page: 1, pageSize: 25 });
    expect(body.athletes.map((row) => row.id)).toEqual([inGroup.id, individual.id]);
    for (const row of body.athletes) {
      expect(sortedKeys(row)).toEqual(COACH_LIST_ROW_KEYS);
      expect(row).toMatchObject({
        status: 'active',
        hasPhoto: false,
        category: { id: catalog.sub16, name: 'Sub-16' },
        technicalLevel: { id: catalog.beginner, name: 'Iniciante' },
        modalities: [{ id: catalog.sprint, name: 'Velocidade' }],
      });
    }
    expectNoFullOnlyValue(response.body, inGroup);
  });

  it('searches a coach list by name only', async () => {
    const trainer = await coach();
    const athlete = await createAthlete({ fullName: `Nome Buscado ${counter++}` });
    await coachThrough(trainer, athlete);

    const byName = await call('GET', '/api/athletes?search=Buscado', trainer);
    expect(byName.json<{ total: number }>().total).toBe(1);
    for (const search of [athlete.cpf, `#${athlete.registrationNumber}`]) {
      const response = await call(
        'GET',
        `/api/athletes?search=${encodeURIComponent(search)}`,
        trainer,
      );
      expect(response.json<{ total: number }>().total).toBe(0);
    }
  });

  it('gives a coach with no coached athlete an empty list', async () => {
    await createAthlete();
    const response = await call('GET', '/api/athletes', await coach());
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      view: 'coach',
      athletes: [],
      page: 1,
      pageSize: 25,
      total: 0,
    });
  });

  it('keeps the full list, tagged full, for management', async () => {
    const athlete = await createAthlete({ fullName: `Lista Gestao ${counter++}` });
    const response = await call(
      'GET',
      `/api/athletes?search=${encodeURIComponent(athlete.cpf)}`,
      await caller(['management']),
    );
    const body = response.json<{ view: string; athletes: Record<string, unknown>[] }>();
    expect(body.view).toBe('full');
    expect(sortedKeys(body.athletes[0]!)).toEqual([
      'birthDate',
      'category',
      'fullName',
      'id',
      'registrationNumber',
      'status',
      'technicalLevel',
    ]);
  });

  it('refuses an ex-coach: 403 on the list, 404 on the athlete', async () => {
    const trainer = await coach();
    const athlete = await createAthlete();
    await coachThrough(trainer, athlete);
    await db().delete(userRoles).where(eq(userRoles.userId, trainer.userId));
    const exCoach = { ...trainer, cookie: await sessionFor(trainer.userId) };

    expect((await call('GET', '/api/athletes', exCoach)).statusCode).toBe(403);
    expect((await call('GET', `/api/athletes/${athlete.id}`, exCoach)).statusCode).toBe(404);
  });
});

// Reads on a coached athlete

describe('reads of a coached athlete by its coach', () => {
  it('GET /athletes/:id gives exactly the coach profile', async () => {
    const trainer = await coach();
    const athlete = await createAthlete({ fullName: 'Perfil Coach' });
    await linkGuardian(athlete);
    await coachThrough(trainer, athlete);

    const response = await call('GET', `/api/athletes/${athlete.id}`, trainer);

    expect(response.statusCode).toBe(200);
    const body = response.json<Record<string, unknown>>();
    expect(sortedKeys(body)).toEqual(COACH_PROFILE_KEYS);
    expect(body).toEqual({
      view: 'coach',
      id: athlete.id,
      fullName: 'Perfil Coach',
      hasPhoto: false,
      birthDate: '2012-05-10',
      sex: 'female',
      phone: '64988881111',
      status: 'active',
      category: { id: catalog.sub16, name: 'Sub-16' },
      technicalLevel: { id: catalog.beginner, name: 'Iniciante' },
      modalities: [
        {
          id: catalog.sprint,
          name: 'Velocidade',
          parentId: catalog.running,
          startedAt: '2026-02-01',
        },
      ],
    });
    expectNoFullOnlyValue(response.body, athlete);
  });

  it('GET /athletes/:id/health gives the health tier', async () => {
    const trainer = await coach();
    const athlete = await createAthlete();
    await coachThrough(trainer, athlete);

    const response = await call('GET', `/api/athletes/${athlete.id}/health`, trainer);

    expect(response.statusCode).toBe(200);
    expect(sortedKeys(response.json())).toEqual(HEALTH_KEYS);
    expect(response.json()).toMatchObject({ bloodType: 'O+', allergies: 'Camarão' });
    expectNoFullOnlyValue(response.body, athlete);
  });

  it('GET /athletes/:id/guardians gives names, relationships and phones only', async () => {
    const trainer = await coach();
    const athlete = await createAthlete();
    const guardian = await linkGuardian(athlete);
    await coachThrough(trainer, athlete);

    const response = await call('GET', `/api/athletes/${athlete.id}/guardians`, trainer);

    expect(response.statusCode).toBe(200);
    const body = response.json<{ view: string; guardians: Record<string, unknown>[] }>();
    expect(sortedKeys(body)).toEqual(['guardians', 'view']);
    expect(body.view).toBe('coach');
    expect(body.guardians).toHaveLength(1);
    expect(sortedKeys(body.guardians[0]!)).toEqual(COACH_GUARDIAN_KEYS);
    expect(body.guardians[0]).toEqual({
      personId: guardian.personId,
      fullName: 'Mãe Rastreada',
      relationship: 'mother',
      phone: '64999990000',
    });
    expectNoFullOnlyValue(response.body, athlete);
  });

  it('GET /athletes/:id/photo streams the photo, and the profile says it exists', async () => {
    const trainer = await coach();
    const athlete = await createAthlete();
    await coachThrough(trainer, athlete);
    const upload = await multipart(
      `/api/athletes/${athlete.id}/photo`,
      await caller(['management']),
      'PUT',
      [{ name: 'photo', filename: 'foto.png', content: fixtures.png(), contentType: 'image/png' }],
    );
    expect(upload.statusCode).toBe(204);

    expect((await call('GET', `/api/athletes/${athlete.id}/photo`, trainer)).statusCode).toBe(200);
    const profile = await call('GET', `/api/athletes/${athlete.id}`, trainer);
    expect(profile.json()).toMatchObject({ view: 'coach', hasPhoto: true });
    const list = await call('GET', '/api/athletes', trainer);
    expect(list.json()).toMatchObject({ athletes: [{ id: athlete.id, hasPhoto: true }] });
  });

  it('counts an on-leave athlete and an individual assignment dated today', async () => {
    const trainer = await coach();
    const onLeave = await createAthlete({ status: 'on_leave' });
    await coachThrough(trainer, onLeave);
    const assigned = await createAthlete();
    await individualAssignment(trainer, assigned.id, TODAY);

    for (const athlete of [onLeave, assigned]) {
      const response = await call('GET', `/api/athletes/${athlete.id}`, trainer);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ view: 'coach' });
    }
  });

  it('keeps the full projection for management, the athlete and a guardian', async () => {
    const self = await caller();
    const athlete = await createAthlete({ personId: self.personId });
    const guardian = await linkGuardian(athlete);
    const trainer = await coach();
    await coachThrough(trainer, athlete);

    for (const who of [await caller(['management']), self, guardian]) {
      const profile = await call('GET', `/api/athletes/${athlete.id}`, who);
      expect(profile.json()).toMatchObject({ view: 'full', cpf: athlete.cpf, rg: ATHLETE_RG });
      const guardians = await call('GET', `/api/athletes/${athlete.id}/guardians`, who);
      expect(guardians.json()).toMatchObject({
        view: 'full',
        guardians: [{ contactEmail: GUARDIAN_EMAIL, loginStatus: 'active' }],
      });
    }
  });

  it('gives a coach who is also a guardian the full projection of their own child', async () => {
    const trainer = await coach();
    const child = await createAthlete();
    await db().insert(athleteGuardians).values({
      athleteId: child.id,
      guardianPersonId: trainer.personId,
      relationship: 'father',
      isPrimary: true,
    });
    await coachThrough(trainer, child);

    const response = await call('GET', `/api/athletes/${child.id}`, trainer);
    expect(response.json()).toMatchObject({ view: 'full', cpf: child.cpf });
  });
});

// Not coached: 404 on every read

const READS = [
  (id: string) => `/api/athletes/${id}`,
  (id: string) => `/api/athletes/${id}/health`,
  (id: string) => `/api/athletes/${id}/guardians`,
  (id: string) => `/api/athletes/${id}/photo`,
  (id: string) => `/api/athletes/${id}/socioeconomic`,
  (id: string) => `/api/athletes/${id}/documents`,
  (id: string) => `/api/athletes/${id}/history`,
];

describe('a coach on an athlete they do not coach', () => {
  const cases: [string, (trainer: Caller & { coachId: string }) => Promise<TestAthlete>][] = [
    ['an athlete in no group', () => createAthlete()],
    [
      "an athlete in another coach's group",
      async () => {
        const athlete = await createAthlete();
        await coachThrough(await coach(), athlete);
        return athlete;
      },
    ],
    [
      'an athlete removed from the group yesterday',
      async (trainer) => {
        const athlete = await createAthlete();
        await member(await group(trainer.coachId), athlete.id, YESTERDAY);
        return athlete;
      },
    ],
    [
      'an athlete in a deactivated group',
      async (trainer) => {
        const athlete = await createAthlete();
        await member(await group(trainer.coachId, false), athlete.id);
        return athlete;
      },
    ],
    [
      'an inactive athlete in their group',
      async (trainer) => {
        const athlete = await createAthlete({ status: 'inactive' });
        await coachThrough(trainer, athlete);
        return athlete;
      },
    ],
    [
      'an athlete whose individual assignment was yesterday',
      async (trainer) => {
        const athlete = await createAthlete();
        await individualAssignment(trainer, athlete.id, YESTERDAY);
        return athlete;
      },
    ],
  ];

  it.each(cases)(
    'answers 404 on every read of %s, and leaves it out of the list',
    async (_, make) => {
      const trainer = await coach();
      const athlete = await make(trainer);

      for (const url of READS) {
        const response = await call('GET', url(athlete.id), trainer);
        expect({ url: url(athlete.id), status: response.statusCode }).toEqual({
          url: url(athlete.id),
          status: 404,
        });
        expectNoFullOnlyValue(response.body, athlete);
      }
      const list = await call('GET', '/api/athletes', trainer);
      expect(list.json<{ total: number }>().total).toBe(0);
    },
  );
});

// Coached, but still refused: socioeconomic, documents, history and every write

/** Every row a refused request could have changed, for the "database unchanged" check. */
async function snapshot(athlete: TestAthlete) {
  const guardianIds = (
    await db()
      .select({ id: athleteGuardians.guardianPersonId })
      .from(athleteGuardians)
      .where(eq(athleteGuardians.athleteId, athlete.id))
  ).map((row) => row.id);
  const total = async (
    table: typeof auditLogs | typeof files | typeof users | typeof emailOutbox,
  ) =>
    (
      await db()
        .select({ n: count() })
        .from(table as typeof auditLogs)
    )[0]?.n ?? 0;
  return {
    athlete: await db().select().from(athletes).where(eq(athletes.id, athlete.id)),
    people: await db()
      .select()
      .from(people)
      .where(inArray(people.id, [athlete.personId, ...guardianIds]))
      .orderBy(asc(people.id)),
    guardians: await db()
      .select()
      .from(athleteGuardians)
      .where(eq(athleteGuardians.athleteId, athlete.id)),
    modalities: await db()
      .select()
      .from(athleteModalities)
      .where(eq(athleteModalities.athleteId, athlete.id)),
    levels: await db()
      .select()
      .from(athleteLevelHistory)
      .where(eq(athleteLevelHistory.athleteId, athlete.id)),
    socioeconomic: await db()
      .select()
      .from(athleteSocioeconomic)
      .where(eq(athleteSocioeconomic.athleteId, athlete.id)),
    documents: await db()
      .select()
      .from(athleteDocuments)
      .where(eq(athleteDocuments.athleteId, athlete.id)),
    audit: await total(auditLogs),
    files: await total(files),
    users: await total(users),
    outbox: await total(emailOutbox),
  };
}

describe('a coach on a coached athlete: everything but the three reads is refused', () => {
  it.each([
    ['GET socioeconomic', 404, (id: string) => `/api/athletes/${id}/socioeconomic`],
    ['GET documents', 404, (id: string) => `/api/athletes/${id}/documents`],
    ['GET history', 403, (id: string) => `/api/athletes/${id}/history`],
  ] as const)('refuses %s with %i', async (_, status, url) => {
    const trainer = await coach();
    const athlete = await createAthlete();
    await coachThrough(trainer, athlete);
    const response = await call('GET', url(athlete.id), trainer);

    expect(response.statusCode).toBe(status);
    expectNoFullOnlyValue(response.body, athlete);
  });

  type Write = (ids: { athlete: string; guardian: string; modality: string }) => {
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    url: string;
    body?: unknown;
    parts?: FormPart[];
  };

  const writes: [string, number, Write][] = [
    [
      'PATCH profile',
      403,
      ({ athlete }) => ({
        method: 'PATCH',
        url: `/api/athletes/${athlete}`,
        body: { fullName: 'Nome Trocado' },
      }),
    ],
    [
      'PUT level',
      403,
      ({ athlete }) => ({
        method: 'PUT',
        url: `/api/athletes/${athlete}/level`,
        body: { technicalLevelId: catalog.advanced },
      }),
    ],
    [
      'POST modality',
      403,
      ({ athlete }) => ({
        method: 'POST',
        url: `/api/athletes/${athlete}/modalities`,
        body: { modalityId: catalog.field },
      }),
    ],
    [
      'POST modality end',
      403,
      ({ athlete, modality }) => ({
        method: 'POST',
        url: `/api/athletes/${athlete}/modalities/${modality}/end`,
      }),
    ],
    [
      'PUT status',
      403,
      ({ athlete }) => ({
        method: 'PUT',
        url: `/api/athletes/${athlete}/status`,
        body: { status: 'inactive' },
      }),
    ],
    [
      'PUT health',
      403,
      ({ athlete }) => ({
        method: 'PUT',
        url: `/api/athletes/${athlete}/health`,
        body: {
          bloodType: 'A+',
          allergies: 'Nova',
          medicalNotes: null,
          emergencyContactName: 'Outra',
          emergencyContactPhone: '64911112222',
        },
      }),
    ],
    [
      'PUT socioeconomic',
      404,
      ({ athlete }) => ({
        method: 'PUT',
        url: `/api/athletes/${athlete}/socioeconomic`,
        body: {
          familyIncomeRange: 'Outra',
          householdSize: 2,
          schoolType: null,
          socialProgram: false,
        },
      }),
    ],
    [
      'PUT photo',
      403,
      ({ athlete }) => ({
        method: 'PUT',
        url: `/api/athletes/${athlete}/photo`,
        parts: [
          {
            name: 'photo',
            filename: 'foto.png',
            content: fixtures.png(),
            contentType: 'image/png',
          },
        ],
      }),
    ],
    [
      'POST guardian',
      403,
      ({ athlete }) => ({
        method: 'POST',
        url: `/api/athletes/${athlete}/guardians`,
        body: { cpf: nextCpf(), relationship: 'father', fullName: 'Pai Novo' },
      }),
    ],
    [
      'PATCH guardian',
      403,
      ({ athlete, guardian }) => ({
        method: 'PATCH',
        url: `/api/athletes/${athlete}/guardians/${guardian}`,
        body: { phone: '64933334444' },
      }),
    ],
    [
      'DELETE guardian',
      403,
      ({ athlete, guardian }) => ({
        method: 'DELETE',
        url: `/api/athletes/${athlete}/guardians/${guardian}`,
      }),
    ],
    [
      'POST guardian invite',
      403,
      ({ athlete, guardian }) => ({
        method: 'POST',
        url: `/api/athletes/${athlete}/guardians/${guardian}/invite`,
      }),
    ],
    [
      'POST athlete invite',
      403,
      ({ athlete }) => ({
        method: 'POST',
        url: `/api/athletes/${athlete}/invite`,
      }),
    ],
    [
      'POST document',
      404,
      ({ athlete }) => ({
        method: 'POST',
        url: `/api/athletes/${athlete}/documents`,
        parts: [
          { name: 'documentTypeId', value: catalog.documentType },
          {
            name: 'file',
            filename: 'doc.pdf',
            content: fixtures.pdf(),
            contentType: 'application/pdf',
          },
        ],
      }),
    ],
  ];

  it.each(writes)('refuses %s with %i and changes nothing', async (_, status, write) => {
    const trainer = await coach();
    const athlete = await createAthlete();
    const guardian = await linkGuardian(athlete);
    await coachThrough(trainer, athlete);
    const request = write({
      athlete: athlete.id,
      guardian: guardian.personId,
      modality: catalog.sprint,
    });
    const before = await snapshot(athlete);

    const response = request.parts
      ? await multipart(request.url, trainer, request.method as 'PUT' | 'POST', request.parts)
      : await call(request.method, request.url, trainer, request.body);

    expect(response.statusCode).toBe(status);
    expect(await snapshot(athlete)).toEqual(before);
  });

  it('refuses the same writes with 404 on an athlete the coach does not coach', async () => {
    const trainer = await coach();
    const athlete = await createAthlete();
    const before = await snapshot(athlete);

    const response = await call('PATCH', `/api/athletes/${athlete.id}`, trainer, {
      fullName: 'Nome Trocado',
    });

    expect(response.statusCode).toBe(404);
    expect(await snapshot(athlete)).toEqual(before);
  });
});

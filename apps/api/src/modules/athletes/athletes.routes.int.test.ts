import type { StoredRole } from '@escolinha/shared';
import { and, asc, count, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  ENROLLMENT_TEST_NOW,
  nextCpf,
  punctuated,
  TRACKED_ALLERGY,
  TRACKED_INCOME,
  TRACKED_NOTES,
} from '../../../test/helpers/enrollment-forms.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athleteLevelHistory,
  athleteModalities,
  athletes,
  athleteSocioeconomic,
  auditLogs,
  categories,
  modalities,
  people,
  technicalLevels,
} from '../../db/schema/index.js';
import { recordAudit } from '../audit/audit.service.js';
import type {
  athleteHistorySchema,
  athleteListSchema,
  athleteProfileSchema,
} from './athletes.schemas.js';
import { createSession } from '../auth/auth.service.js';
import { seedCatalogDefaults } from '../catalogs/catalogs.seed.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
/** The test clock's day in Rio Verde (2026-11-25): the reference year for categories is 2026. */
const TODAY = '2026-11-25';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;

const db = () => connection.db;

const levelIds: Record<string, string> = {};
const modalityIds: Record<string, string> = {};
const categoryIds: Record<string, string> = {};

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  await seedCatalogDefaults(connection.db);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    now: () => ENROLLMENT_TEST_NOW,
  });
  for (const level of await db().select().from(technicalLevels)) levelIds[level.name] = level.id;
  for (const modality of await db().select().from(modalities)) {
    modalityIds[modality.name] = modality.id;
  }
  for (const category of await db().select().from(categories)) {
    categoryIds[category.name] = category.id;
  }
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
}

let counter = 0;
const uniqueEmail = (prefix: string) => `${prefix}-${counter++}@example.org`;

async function caller(roles: StoredRole[] = []): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: uniqueEmail('atletas'),
    password: PASSWORD,
    roles,
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, personId: user.personId, cookie: session.token };
}

let registrationCounter = 5000;

interface AthleteInput {
  fullName?: string;
  birthDate?: string;
  cpf?: string;
  status?: 'active' | 'on_leave' | 'inactive';
  level?: string;
  modalities?: string[];
  /** Turn an existing person (a caller's) into the athlete: the "self" case. */
  personId?: string;
}

interface TestAthlete {
  id: string;
  personId: string;
  registrationNumber: number;
  cpf: string;
}

/** An athlete as the approval stores one, with health and socioeconomic values to look for. */
async function createAthlete(input: AthleteInput = {}): Promise<TestAthlete> {
  const cpf = input.cpf ?? nextCpf();
  const personValues = {
    fullName: input.fullName ?? 'Atleta de Teste',
    cpf,
    rg: '1234567',
    birthDate: input.birthDate ?? '2012-05-10',
    sex: 'female' as const,
    phone: '64988881111',
    contactEmail: 'atleta@example.org',
    addressZip: '75901000',
    addressStreet: 'Rua das Flores',
    addressNumber: '120',
    addressComplement: null,
    addressDistrict: 'Centro',
    addressCity: 'Rio Verde',
    addressState: 'GO',
  };
  let personId = input.personId;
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
      schoolName: 'Escola Estadual',
      schoolGrade: '7º ano',
      technicalLevelId: input.level ? levelIds[input.level] : null,
      bloodType: 'O+',
      allergies: TRACKED_ALLERGY,
      medicalNotes: TRACKED_NOTES,
      emergencyContactName: 'Ana',
      emergencyContactPhone: '64977776666',
      shirtSize: 'M',
      shortsSize: 'M',
      shoeSize: 36,
      imageConsent: true,
      status: input.status ?? 'active',
      enrolledAt: '2026-02-01',
      leftAt: input.status === 'inactive' ? '2026-06-01' : null,
    })
    .returning({ id: athletes.id });
  const athleteId = athlete!.id;
  await db().insert(athleteSocioeconomic).values({
    athleteId,
    familyIncomeRange: TRACKED_INCOME,
    householdSize: 4,
  });
  for (const name of input.modalities ?? []) {
    await db()
      .insert(athleteModalities)
      .values({ athleteId, modalityId: modalityIds[name]!, startedAt: '2026-02-01' });
  }
  return { id: athleteId, personId, registrationNumber, cpf };
}

async function guardianOf(athlete: TestAthlete): Promise<Caller> {
  const guardian = await caller();
  await db().insert(athleteGuardians).values({
    athleteId: athlete.id,
    guardianPersonId: guardian.personId,
    relationship: 'mother',
    isPrimary: true,
  });
  return guardian;
}

/** An athlete with a login of their own (the "self" case). */
async function selfAthlete(
  input: AthleteInput = {},
): Promise<{ athlete: TestAthlete; self: Caller }> {
  const self = await caller();
  const athlete = await createAthlete({ ...input, personId: self.personId });
  return { athlete, self };
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT';

function call(method: Method, url: string, who: Caller | null, payload?: unknown) {
  return app.inject({
    method,
    url,
    remoteAddress: '10.125.0.1',
    headers: {
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
    },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

const list = (query: string, who: Caller | null) => call('GET', `/api/athletes?${query}`, who);
const profile = (id: string, who: Caller | null) => call('GET', `/api/athletes/${id}`, who);
const patch = (id: string, who: Caller | null, body: unknown) =>
  call('PATCH', `/api/athletes/${id}`, who, body);
const setLevel = (id: string, who: Caller | null, technicalLevelId: string) =>
  call('PUT', `/api/athletes/${id}/level`, who, { technicalLevelId });
const addModality = (id: string, who: Caller | null, modalityId: string) =>
  call('POST', `/api/athletes/${id}/modalities`, who, { modalityId });
const endModality = (id: string, who: Caller | null, modalityId: string) =>
  call('POST', `/api/athletes/${id}/modalities/${modalityId}/end`, who);
const setStatus = (id: string, who: Caller | null, status: string) =>
  call('PUT', `/api/athletes/${id}/status`, who, { status });
const history = (id: string, who: Caller | null, query = '') =>
  call('GET', `/api/athletes/${id}/history${query}`, who);

type ListBody = z.output<typeof athleteListSchema>;
type ProfileBody = z.output<typeof athleteProfileSchema>;
type HistoryBody = z.output<typeof athleteHistorySchema>;
interface ErrorBody {
  error: { code: string; message: string };
}

const NOT_FOUND = { error: { code: 'not_found', message: 'Atleta não encontrado.' } };

/** Everything these routes write, for one athlete: a refused request must leave it identical. */
async function athleteState(athlete: TestAthlete) {
  const [athleteRow] = await db().select().from(athletes).where(eq(athletes.id, athlete.id));
  const [personRow] = await db().select().from(people).where(eq(people.id, athlete.personId));
  const modalityRows = await db()
    .select()
    .from(athleteModalities)
    .where(eq(athleteModalities.athleteId, athlete.id))
    .orderBy(asc(athleteModalities.id));
  const levelRows = await db()
    .select()
    .from(athleteLevelHistory)
    .where(eq(athleteLevelHistory.athleteId, athlete.id));
  const [audits] = await db().select({ total: count() }).from(auditLogs);
  return { athleteRow, personRow, modalityRows, levelRows, audits: audits?.total };
}

async function auditsFor(entity: string, entityId: string, action: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.entity, entity),
        eq(auditLogs.entityId, entityId),
        eq(auditLogs.action, action),
      ),
    )
    .orderBy(asc(auditLogs.id));
}

// GET /athletes

describe('GET /athletes', () => {
  // One tag per describe, so these athletes are the only ones a search finds.
  const TAG = 'Listagem';
  let sub14Late: TestAthlete; // born 2013-01-01: 13 in 2026, Sub-14
  let sub14Early: TestAthlete; // born 2014-12-31: 12 in 2026, Sub-14
  let iniciacao: TestAthlete; // born 2015-01-01: 11 in 2026, Iniciação
  let sub16: TestAthlete; // born 2012-12-31: 14 in 2026, Sub-16
  let management: Caller;

  beforeAll(async () => {
    management = await caller(['management']);
    sub14Late = await createAthlete({
      fullName: `Ana ${TAG}`,
      birthDate: '2013-01-01',
      level: 'Iniciante',
      modalities: ['Velocidade'],
    });
    sub14Early = await createAthlete({
      fullName: `Bruna ${TAG}`,
      birthDate: '2014-12-31',
      level: 'Avançado',
      modalities: ['Saltos'],
      status: 'on_leave',
    });
    iniciacao = await createAthlete({
      fullName: `Carla ${TAG}`,
      birthDate: '2015-01-01',
      modalities: ['Fundo'],
    });
    sub16 = await createAthlete({
      fullName: `Daniela ${TAG}`,
      birthDate: '2012-12-31',
      level: 'Iniciante',
      status: 'inactive',
    });
    // An ended modality never matches the modality filter.
    await db()
      .update(athleteModalities)
      .set({ endedAt: '2026-03-01' })
      .where(eq(athleteModalities.athleteId, iniciacao.id));
    await db().insert(athleteModalities).values({
      athleteId: sub16.id,
      modalityId: modalityIds.Velocidade!,
      startedAt: '2026-01-01',
      endedAt: '2026-02-01',
    });
  });

  const ids = (body: { athletes: { id: string }[] }) => body.athletes.map((row) => row.id);

  it('answers 401 without a session', async () => {
    const response = await list('', null);
    expect(response.statusCode).toBe(401);
  });

  it.each([
    ['a coach', ['coach'] as StoredRole[]],
    ['a user with no role', [] as StoredRole[]],
  ])('answers 403 to %s', async (_label, roles) => {
    const response = await list('', await caller(roles));
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toEqual({
      error: { code: 'forbidden', message: 'Você não tem permissão para isso.' },
    });
  });

  it('answers 403 to an athlete and to a guardian', async () => {
    const { athlete, self } = await selfAthlete();
    const guardian = await guardianOf(athlete);
    expect((await list('', self)).statusCode).toBe(403);
    expect((await list('', guardian)).statusCode).toBe(403);
  });

  it('lists every matching athlete by name for management, with the computed category', async () => {
    const response = await list(`search=${TAG}`, management);
    expect(response.statusCode).toBe(200);
    const body = response.json<ListBody>();
    expect(body.total).toBe(4);
    expect(body.page).toBe(1);
    expect(body.pageSize).toBe(25);
    expect(ids(body)).toEqual([sub14Late.id, sub14Early.id, iniciacao.id, sub16.id]);
    expect(body.athletes[0]).toEqual({
      id: sub14Late.id,
      registrationNumber: sub14Late.registrationNumber,
      fullName: `Ana ${TAG}`,
      birthDate: '2013-01-01',
      category: { id: categoryIds['Sub-14'], name: 'Sub-14' },
      technicalLevel: { id: levelIds.Iniciante, name: 'Iniciante' },
      status: 'active',
    });
    expect(body.athletes[2]!.category).toEqual({ id: categoryIds['Iniciação'], name: 'Iniciação' });
    expect(body.athletes[2]!.technicalLevel).toBeNull();
    expect(body.athletes[3]!.category).toEqual({ id: categoryIds['Sub-16'], name: 'Sub-16' });
  });

  it('lists for admin too', async () => {
    const response = await list(`search=${TAG}`, await caller(['admin']));
    expect(response.statusCode).toBe(200);
    expect(response.json<ListBody>().total).toBe(4);
  });

  it('never returns CPF, health or socioeconomic data in a row', async () => {
    const response = await list(`search=${TAG}`, management);
    const text = response.body;
    expect(text).not.toContain(sub14Late.cpf);
    expect(text).not.toContain(TRACKED_ALLERGY);
    expect(text).not.toContain(TRACKED_NOTES);
    expect(text).not.toContain(TRACKED_INCOME);
  });

  it('finds an athlete by CPF, typed with or without punctuation', async () => {
    const plain = await list(`search=${sub14Early.cpf}`, management);
    expect(ids(plain.json<ListBody>())).toEqual([sub14Early.id]);
    const typed = await list(
      `search=${encodeURIComponent(punctuated(sub14Early.cpf))}`,
      management,
    );
    expect(ids(typed.json<ListBody>())).toEqual([sub14Early.id]);
  });

  it('finds an athlete by registration number, with or without the #', async () => {
    const number = String(sub16.registrationNumber);
    expect(ids((await list(`search=${number}`, management)).json<ListBody>())).toContain(sub16.id);
    const hashed = await list(`search=${encodeURIComponent(`#${number}`)}`, management);
    expect(ids(hashed.json<ListBody>())).toEqual([sub16.id]);
  });

  it('treats LIKE wildcards in a search as plain text', async () => {
    const response = await list(`search=${encodeURIComponent('%')}`, management);
    expect(response.json<ListBody>().total).toBe(0);
  });

  it('filters by status', async () => {
    const response = await list(`search=${TAG}&status=on_leave`, management);
    expect(ids(response.json<ListBody>())).toEqual([sub14Early.id]);
  });

  it('filters by technical level', async () => {
    const response = await list(`search=${TAG}&technicalLevelId=${levelIds.Iniciante}`, management);
    expect(ids(response.json<ListBody>())).toEqual([sub14Late.id, sub16.id]);
  });

  it('filters by a current modality, never an ended one', async () => {
    const response = await list(`search=${TAG}&modalityId=${modalityIds.Velocidade}`, management);
    expect(ids(response.json<ListBody>())).toEqual([sub14Late.id]);
    const ended = await list(`search=${TAG}&modalityId=${modalityIds.Fundo}`, management);
    expect(ids(ended.json<ListBody>())).toEqual([]);
  });

  it('filters by a parent modality through its children', async () => {
    const response = await list(`search=${TAG}&modalityId=${modalityIds.Campo}`, management);
    expect(ids(response.json<ListBody>())).toEqual([sub14Early.id]);
  });

  it('filters by computed category at both edges of the birth-year range', async () => {
    const response = await list(`search=${TAG}&categoryId=${categoryIds['Sub-14']}`, management);
    expect(ids(response.json<ListBody>())).toEqual([sub14Late.id, sub14Early.id]);
  });

  it('filters by an open-ended category', async () => {
    const response = await list(`search=${TAG}&categoryId=${categoryIds['Iniciação']}`, management);
    expect(ids(response.json<ListBody>())).toEqual([iniciacao.id]);
  });

  it('returns nothing for an unknown or inactive category', async () => {
    const unknown = await list(`search=${TAG}&categoryId=${MISSING_ID}`, management);
    expect(unknown.statusCode).toBe(200);
    expect(unknown.json<ListBody>().total).toBe(0);
    await db()
      .update(categories)
      .set({ active: false })
      .where(eq(categories.id, categoryIds['Sub-16']!));
    try {
      const inactive = await list(`search=${TAG}&categoryId=${categoryIds['Sub-16']}`, management);
      expect(inactive.json<ListBody>().total).toBe(0);
      // An inactive category is never computed either.
      const all = await list(`search=${TAG}`, management);
      expect(all.json<ListBody>().athletes[3]!.category).toBeNull();
    } finally {
      await db()
        .update(categories)
        .set({ active: true })
        .where(eq(categories.id, categoryIds['Sub-16']!));
    }
  });

  it('pages the results', async () => {
    const first = await list(`search=${TAG}&pageSize=3`, management);
    expect(first.json<ListBody>().total).toBe(4);
    expect(ids(first.json<ListBody>())).toEqual([sub14Late.id, sub14Early.id, iniciacao.id]);
    const second = await list(`search=${TAG}&pageSize=3&page=2`, management);
    expect(ids(second.json<ListBody>())).toEqual([sub16.id]);
  });

  it.each([
    'pageSize=0',
    'pageSize=101',
    'page=0',
    'status=retired',
    'categoryId=nope',
    'modalityId=nope',
    'technicalLevelId=nope',
    `search=${'a'.repeat(121)}`,
  ])('answers 400 to %s', async (query) => {
    const response = await list(query, management);
    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().error.code).toBe('validation_failed');
  });
});

// GET /athletes/:id

describe('GET /athletes/:id', () => {
  let athlete: TestAthlete;
  let self: Caller;
  let guardian: Caller;

  beforeAll(async () => {
    ({ athlete, self } = await selfAthlete({
      fullName: 'Perfil Atleta',
      birthDate: '2013-07-20',
      level: 'Intermediário',
      modalities: ['Velocidade', 'Barreiras'],
    }));
    guardian = await guardianOf(athlete);
    // An ended modality is history, not a current modality.
    await db()
      .update(athleteModalities)
      .set({ endedAt: '2026-05-01' })
      .where(
        and(
          eq(athleteModalities.athleteId, athlete.id),
          eq(athleteModalities.modalityId, modalityIds.Barreiras!),
        ),
      );
  });

  const expectedProfile = () => ({
    id: athlete.id,
    registrationNumber: athlete.registrationNumber,
    status: 'active',
    enrolledAt: '2026-02-01',
    leftAt: null,
    fullName: 'Perfil Atleta',
    cpf: athlete.cpf,
    rg: '1234567',
    birthDate: '2013-07-20',
    sex: 'female',
    phone: '64988881111',
    contactEmail: 'atleta@example.org',
    addressZip: '75901000',
    addressStreet: 'Rua das Flores',
    addressNumber: '120',
    addressComplement: null,
    addressDistrict: 'Centro',
    addressCity: 'Rio Verde',
    addressState: 'GO',
    schoolName: 'Escola Estadual',
    schoolGrade: '7º ano',
    shirtSize: 'M',
    shortsSize: 'M',
    shoeSize: 36,
    emergencyContactName: 'Ana',
    emergencyContactPhone: '64977776666',
    imageConsent: true,
    category: { id: categoryIds['Sub-14'], name: 'Sub-14' },
    technicalLevel: { id: levelIds['Intermediário'], name: 'Intermediário' },
    modalities: [
      {
        id: modalityIds.Velocidade,
        name: 'Velocidade',
        parentId: modalityIds.Corrida,
        startedAt: '2026-02-01',
      },
    ],
  });

  it.each([
    ['the athlete themself', () => self],
    ['a linked guardian', () => guardian],
  ])('answers 200 to %s with personal and sport data', async (_label, who) => {
    const response = await profile(athlete.id, who());
    expect(response.statusCode).toBe(200);
    expect(response.json<unknown>()).toEqual(expectedProfile());
  });

  it.each([['management'], ['admin']] as [StoredRole][])('answers 200 to %s', async (role) => {
    const response = await profile(athlete.id, await caller([role]));
    expect(response.statusCode).toBe(200);
    expect(response.json<unknown>()).toEqual(expectedProfile());
  });

  it('never returns health or socioeconomic data (M4-D15)', async () => {
    const response = await profile(athlete.id, guardian);
    const body = response.json<Record<string, unknown>>();
    for (const field of [
      'bloodType',
      'allergies',
      'medicalNotes',
      'socioeconomic',
      'familyIncomeRange',
    ]) {
      expect(body).not.toHaveProperty(field);
    }
    expect(response.body).not.toContain(TRACKED_ALLERGY);
    expect(response.body).not.toContain(TRACKED_NOTES);
    expect(response.body).not.toContain(TRACKED_INCOME);
  });

  it('answers 404 to a guardian of another athlete, exactly as for a missing athlete', async () => {
    const other = await guardianOf(await createAthlete());
    const response = await profile(athlete.id, other);
    const missing = await profile(MISSING_ID, other);
    expect(response.statusCode).toBe(404);
    expect(response.json<unknown>()).toEqual(NOT_FOUND);
    expect(missing.statusCode).toBe(404);
    expect(missing.json<unknown>()).toEqual(NOT_FOUND);
    expect(response.body).not.toContain('Perfil Atleta');
  });

  it.each([
    ['another athlete', async () => (await selfAthlete()).self],
    ['a coach (no athlete access in M4)', () => caller(['coach'])],
    ['a user with no role', () => caller()],
  ])('answers 404 to %s', async (_label, who) => {
    const response = await profile(athlete.id, await who());
    expect(response.statusCode).toBe(404);
    expect(response.json<unknown>()).toEqual(NOT_FOUND);
  });

  it('answers 401 without a session and 400 to an id that is not a uuid', async () => {
    expect((await profile(athlete.id, null)).statusCode).toBe(401);
    expect((await profile('nope', self)).statusCode).toBe(400);
  });
});

// PATCH /athletes/:id

describe('PATCH /athletes/:id', () => {
  it('lets a guardian correct the phone: stored as digits and audited as person.update', async () => {
    const athlete = await createAthlete();
    const guardian = await guardianOf(athlete);
    const response = await patch(athlete.id, guardian, { phone: '(64) 99123-4567' });
    expect(response.statusCode).toBe(200);
    expect(response.json<ProfileBody>().phone).toBe('64991234567');
    const [person] = await db().select().from(people).where(eq(people.id, athlete.personId));
    expect(person!.phone).toBe('64991234567');
    const [entry] = await auditsFor('person', athlete.personId, 'person.update');
    expect(entry!.actorUserId).toBe(guardian.userId);
    expect(entry!.changes).toEqual({ phone: { before: '64988881111', after: '64991234567' } });
    // Nothing on the athlete row changed, so no athlete.update entry.
    expect(await auditsFor('athlete', athlete.id, 'athlete.update')).toEqual([]);
  });

  it('lets the athlete themself edit school and sizes, audited as athlete.update', async () => {
    const { athlete, self } = await selfAthlete();
    const response = await patch(athlete.id, self, {
      schoolName: 'Colégio Novo',
      shoeSize: 37,
      shortsSize: null,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<unknown>()).toMatchObject({
      schoolName: 'Colégio Novo',
      shoeSize: 37,
      shortsSize: null,
    });
    const [entry] = await auditsFor('athlete', athlete.id, 'athlete.update');
    expect(entry!.actorUserId).toBe(self.userId);
    expect(entry!.changes).toEqual({
      schoolName: { before: 'Escola Estadual', after: 'Colégio Novo' },
      shoeSize: { before: 36, after: 37 },
      shortsSize: { before: 'M', after: null },
    });
    expect(await auditsFor('person', athlete.personId, 'person.update')).toEqual([]);
  });

  it('writes no audit entry when the sent values equal the stored ones', async () => {
    const athlete = await createAthlete();
    const guardian = await guardianOf(athlete);
    const samePhone = await patch(athlete.id, guardian, { phone: '64988881111' });
    expect(samePhone.statusCode).toBe(200);
    expect(await auditsFor('person', athlete.personId, 'person.update')).toEqual([]);

    const { athlete: own, self } = await selfAthlete();
    const sameSchool = await patch(own.id, self, { schoolName: 'Escola Estadual', shoeSize: 36 });
    expect(sameSchool.statusCode).toBe(200);
    expect(await auditsFor('athlete', own.id, 'athlete.update')).toEqual([]);
    expect(await auditsFor('person', own.personId, 'person.update')).toEqual([]);
  });

  it('records the image consent time when consent is given again', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    await patch(athlete.id, management, { imageConsent: false });
    let [row] = await db().select().from(athletes).where(eq(athletes.id, athlete.id));
    expect(row!.imageConsent).toBe(false);
    expect(row!.imageConsentAt).toBeNull();
    await patch(athlete.id, management, { imageConsent: true });
    [row] = await db().select().from(athletes).where(eq(athletes.id, athlete.id));
    expect(row!.imageConsent).toBe(true);
    expect(row!.imageConsentAt).toEqual(ENROLLMENT_TEST_NOW);
  });

  it.each([
    ['cpf', () => punctuated(nextCpf()), 'O CPF só pode ser alterado pela gestão.'],
    ['birthDate', () => '2013-01-01', 'A data de nascimento só pode ser alterada pela gestão.'],
  ])(
    'refuses %s from a guardian with 403 locked_field, saving nothing',
    async (field, value, message) => {
      const athlete = await createAthlete();
      const guardian = await guardianOf(athlete);
      const before = await athleteState(athlete);
      const response = await patch(athlete.id, guardian, {
        phone: '64991234567',
        [field]: value(),
      });
      expect(response.statusCode).toBe(403);
      expect(response.json<unknown>()).toEqual({ error: { code: 'locked_field', message } });
      expect(await athleteState(athlete)).toEqual(before);
    },
  );

  it('refuses the CPF from the athlete themself, even unchanged', async () => {
    const { athlete, self } = await selfAthlete();
    const before = await athleteState(athlete);
    const response = await patch(athlete.id, self, { cpf: athlete.cpf });
    expect(response.statusCode).toBe(403);
    expect(response.json<ErrorBody>().error.code).toBe('locked_field');
    expect(await athleteState(athlete)).toEqual(before);
  });

  // M4-D23: M4-D22 trusts the stored contact email for invites, so a guardian never changes it.
  const CONTACT_EMAIL_LOCKED = {
    error: {
      code: 'locked_field',
      message: 'O e-mail de contato só pode ser alterado pelo próprio atleta ou pela gestão.',
    },
  };

  it('refuses the contact email from a guardian with 403 locked_field, saving nothing', async () => {
    const athlete = await createAthlete({ birthDate: '2000-01-01' });
    const guardian = await guardianOf(athlete);
    const before = await athleteState(athlete);
    const response = await patch(athlete.id, guardian, {
      phone: '64991234567',
      contactEmail: 'responsavel@example.org',
    });
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toEqual(CONTACT_EMAIL_LOCKED);
    expect(await athleteState(athlete)).toEqual(before);
  });

  it('refuses the stored contact email from a guardian too, even unchanged', async () => {
    const athlete = await createAthlete();
    const guardian = await guardianOf(athlete);
    const before = await athleteState(athlete);
    const response = await patch(athlete.id, guardian, { contactEmail: 'atleta@example.org' });
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toEqual(CONTACT_EMAIL_LOCKED);
    expect(await athleteState(athlete)).toEqual(before);
  });

  it('refuses a cleared contact email from a guardian', async () => {
    const athlete = await createAthlete();
    const guardian = await guardianOf(athlete);
    const before = await athleteState(athlete);
    const response = await patch(athlete.id, guardian, { contactEmail: null });
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toEqual(CONTACT_EMAIL_LOCKED);
    expect(await athleteState(athlete)).toEqual(before);
  });

  it('lets an adult athlete change their own contact email, audited as person.update', async () => {
    const { athlete, self } = await selfAthlete({ birthDate: '2000-01-01' });
    const response = await patch(athlete.id, self, { contactEmail: 'Novo@Example.org' });
    expect(response.statusCode).toBe(200);
    expect(response.json<ProfileBody>().contactEmail).toBe('novo@example.org');
    const [entry] = await auditsFor('person', athlete.personId, 'person.update');
    expect(entry!.actorUserId).toBe(self.userId);
    expect(entry!.changes).toEqual({
      contactEmail: { before: 'atleta@example.org', after: 'novo@example.org' },
    });
  });

  it('lets a minor athlete change their own contact email', async () => {
    const { athlete, self } = await selfAthlete();
    const response = await patch(athlete.id, self, { contactEmail: 'minha@example.org' });
    expect(response.statusCode).toBe(200);
    expect(response.json<ProfileBody>().contactEmail).toBe('minha@example.org');
  });

  it.each([
    ['management', ['management'] as StoredRole[]],
    ['admin', ['admin'] as StoredRole[]],
  ])('lets %s change the contact email, audited as person.update', async (_label, roles) => {
    const athlete = await createAthlete();
    const staff = await caller(roles);
    const response = await patch(athlete.id, staff, { contactEmail: 'gestao@example.org' });
    expect(response.statusCode).toBe(200);
    expect(response.json<ProfileBody>().contactEmail).toBe('gestao@example.org');
    const [entry] = await auditsFor('person', athlete.personId, 'person.update');
    expect(entry!.actorUserId).toBe(staff.userId);
    expect(entry!.changes).toEqual({
      contactEmail: { before: 'atleta@example.org', after: 'gestao@example.org' },
    });
  });

  // M4-D23: a minor's image consent comes from a guardian or management (LGPD art. 14).
  const IMAGE_CONSENT_LOCKED = {
    error: {
      code: 'locked_field',
      message:
        'A autorização de uso de imagem de atleta menor de idade só pode ser dada por um responsável ou pela gestão.',
    },
  };

  /** Withdraws the consent in the database, so a later `true` is a real change. */
  async function withdrawConsent(athlete: TestAthlete) {
    await db()
      .update(athletes)
      .set({ imageConsent: false, imageConsentAt: null })
      .where(eq(athletes.id, athlete.id));
  }

  it('refuses image consent from a minor athlete about themself, saving nothing', async () => {
    const { athlete, self } = await selfAthlete();
    await withdrawConsent(athlete);
    const before = await athleteState(athlete);
    const response = await patch(athlete.id, self, { imageConsent: true, shoeSize: 38 });
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toEqual(IMAGE_CONSENT_LOCKED);
    expect(await athleteState(athlete)).toEqual(before);
  });

  it('refuses image consent from a minor athlete even when it is already given', async () => {
    const { athlete, self } = await selfAthlete();
    const before = await athleteState(athlete);
    const response = await patch(athlete.id, self, { imageConsent: true });
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toEqual(IMAGE_CONSENT_LOCKED);
    expect(await athleteState(athlete)).toEqual(before);
  });

  it('refuses image consent from an athlete who turns 18 tomorrow', async () => {
    const { athlete, self } = await selfAthlete({ birthDate: '2008-11-26' });
    await withdrawConsent(athlete);
    const response = await patch(athlete.id, self, { imageConsent: true });
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toEqual(IMAGE_CONSENT_LOCKED);
  });

  it('counts an athlete with no stored birth date as a minor: no image consent about themself', async () => {
    const { athlete, self } = await selfAthlete();
    await db().update(people).set({ birthDate: null }).where(eq(people.id, athlete.personId));
    await withdrawConsent(athlete);
    const before = await athleteState(athlete);
    const response = await patch(athlete.id, self, { imageConsent: true, shoeSize: 38 });
    expect(response.statusCode).toBe(403);
    expect(response.json<unknown>()).toEqual(IMAGE_CONSENT_LOCKED);
    expect(await athleteState(athlete)).toEqual(before);
  });

  it('lets a minor athlete withdraw their own image consent, audited as athlete.update', async () => {
    const { athlete, self } = await selfAthlete();
    const response = await patch(athlete.id, self, { imageConsent: false });
    expect(response.statusCode).toBe(200);
    expect(response.json<ProfileBody>().imageConsent).toBe(false);
    const [row] = await db().select().from(athletes).where(eq(athletes.id, athlete.id));
    expect(row!.imageConsentAt).toBeNull();
    const [entry] = await auditsFor('athlete', athlete.id, 'athlete.update');
    expect(entry!.actorUserId).toBe(self.userId);
    expect(entry!.changes).toEqual({ imageConsent: { before: true, after: false } });
  });

  it('lets an athlete who turned 18 today give their own image consent', async () => {
    const { athlete, self } = await selfAthlete({ birthDate: '2008-11-25' });
    await withdrawConsent(athlete);
    const response = await patch(athlete.id, self, { imageConsent: true });
    expect(response.statusCode).toBe(200);
    const [row] = await db().select().from(athletes).where(eq(athletes.id, athlete.id));
    expect(row!.imageConsent).toBe(true);
    expect(row!.imageConsentAt).toEqual(ENROLLMENT_TEST_NOW);
  });

  it("lets a guardian give a minor's image consent, recording its time and audit", async () => {
    const athlete = await createAthlete();
    await withdrawConsent(athlete);
    const guardian = await guardianOf(athlete);
    const response = await patch(athlete.id, guardian, { imageConsent: true });
    expect(response.statusCode).toBe(200);
    expect(response.json<ProfileBody>().imageConsent).toBe(true);
    const [row] = await db().select().from(athletes).where(eq(athletes.id, athlete.id));
    expect(row!.imageConsentAt).toEqual(ENROLLMENT_TEST_NOW);
    const [entry] = await auditsFor('athlete', athlete.id, 'athlete.update');
    expect(entry!.actorUserId).toBe(guardian.userId);
    expect(entry!.changes).toEqual({ imageConsent: { before: false, after: true } });
  });

  it("lets a guardian withdraw a minor's image consent", async () => {
    const athlete = await createAthlete();
    const guardian = await guardianOf(athlete);
    const response = await patch(athlete.id, guardian, { imageConsent: false });
    expect(response.statusCode).toBe(200);
    expect(response.json<ProfileBody>().imageConsent).toBe(false);
  });

  it('lets management change the CPF, audited with both values', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const newCpf = nextCpf();
    const response = await patch(athlete.id, management, { cpf: punctuated(newCpf) });
    expect(response.statusCode).toBe(200);
    expect(response.json<ProfileBody>().cpf).toBe(newCpf);
    const [entry] = await auditsFor('person', athlete.personId, 'person.update');
    expect(entry!.changes).toEqual({ cpf: { before: athlete.cpf, after: newCpf } });
  });

  it('lets admin change the birth date, which moves the computed category', async () => {
    const athlete = await createAthlete({ birthDate: '2013-06-01' });
    const response = await patch(athlete.id, await caller(['admin']), { birthDate: '2011-06-01' });
    expect(response.statusCode).toBe(200);
    expect(response.json<ProfileBody>().birthDate).toBe('2011-06-01');
    expect(response.json<ProfileBody>().category).toEqual({
      id: categoryIds['Sub-16'],
      name: 'Sub-16',
    });
  });

  it('answers 409 cpf_in_use when the CPF belongs to another person, saving nothing', async () => {
    const athlete = await createAthlete();
    const other = await createAthlete();
    const management = await caller(['management']);
    const before = await athleteState(athlete);
    const response = await patch(athlete.id, management, { cpf: other.cpf, phone: '64991234567' });
    expect(response.statusCode).toBe(409);
    expect(response.json<ErrorBody>().error.code).toBe('cpf_in_use');
    expect(await athleteState(athlete)).toEqual(before);
  });

  it.each([
    ['a guardian of another athlete', async () => guardianOf(await createAthlete())],
    ['another athlete', async () => (await selfAthlete()).self],
    ['a coach', () => caller(['coach'])],
  ])('answers 404 to %s and changes nothing', async (_label, who) => {
    const athlete = await createAthlete();
    const before = await athleteState(athlete);
    const response = await patch(athlete.id, await who(), { phone: '64991234567' });
    expect(response.statusCode).toBe(404);
    expect(response.json<unknown>()).toEqual(NOT_FOUND);
    expect(await athleteState(athlete)).toEqual(before);
  });

  it('answers 401 without a session, changing nothing', async () => {
    const athlete = await createAthlete();
    const before = await athleteState(athlete);
    expect((await patch(athlete.id, null, { phone: '64991234567' })).statusCode).toBe(401);
    expect(await athleteState(athlete)).toEqual(before);
  });

  it.each([
    ['an empty body', {}],
    ['an invalid phone', { phone: '123' }],
    ['an invalid CPF', { cpf: '111.111.111-11' }],
    ['a future birth date', { birthDate: '2027-01-01' }],
    ['an unknown field', { bloodType: 'A+' }],
    ['a null full name', { fullName: null }],
    ['an invalid state', { addressState: 'Goiás' }],
    ['a state that is not a Brazilian UF', { addressState: 'XX' }],
    ['a lower-case state', { addressState: 'go' }],
  ])('answers 400 to %s', async (_label, body) => {
    const athlete = await createAthlete();
    const response = await patch(athlete.id, await caller(['management']), body);
    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().error.code).toBe('validation_failed');
  });
});

// Sport data: level, modalities, status

describe('PUT /athletes/:id/level', () => {
  it('sets the level for management, writing a level history row and an audit entry', async () => {
    const athlete = await createAthlete({ level: 'Iniciante' });
    const management = await caller(['management']);
    const response = await setLevel(athlete.id, management, levelIds['Avançado']!);
    expect(response.statusCode).toBe(200);
    expect(response.json<ProfileBody>().technicalLevel).toEqual({
      id: levelIds['Avançado'],
      name: 'Avançado',
    });
    const rows = await db()
      .select()
      .from(athleteLevelHistory)
      .where(eq(athleteLevelHistory.athleteId, athlete.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      technicalLevelId: levelIds['Avançado'],
      changedBy: management.userId,
    });
    const [entry] = await auditsFor('athlete', athlete.id, 'athlete.level_change');
    expect(entry!.changes).toEqual({
      technicalLevelId: { before: levelIds.Iniciante, after: levelIds['Avançado'] },
    });
  });

  it('writes nothing when the level is already the current one', async () => {
    const athlete = await createAthlete({ level: 'Iniciante' });
    const before = await athleteState(athlete);
    const response = await setLevel(athlete.id, await caller(['admin']), levelIds.Iniciante!);
    expect(response.statusCode).toBe(200);
    expect(await athleteState(athlete)).toEqual(before);
  });

  it('answers 400 invalid_level for an unknown or inactive level', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const unknown = await setLevel(athlete.id, management, MISSING_ID);
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json<ErrorBody>().error.code).toBe('invalid_level');
    const [inactive] = await db()
      .insert(technicalLevels)
      .values({ name: 'Antigo', position: 99, active: false })
      .returning({ id: technicalLevels.id });
    const response = await setLevel(athlete.id, management, inactive!.id);
    expect(response.statusCode).toBe(400);
  });

  it('answers 403 to a guardian and 404 to a coach, changing nothing', async () => {
    const athlete = await createAthlete({ level: 'Iniciante' });
    const guardian = await guardianOf(athlete);
    const before = await athleteState(athlete);
    const refused = await setLevel(athlete.id, guardian, levelIds['Avançado']!);
    expect(refused.statusCode).toBe(403);
    expect(refused.json<ErrorBody>().error.code).toBe('forbidden');
    const hidden = await setLevel(athlete.id, await caller(['coach']), levelIds['Avançado']!);
    expect(hidden.statusCode).toBe(404);
    expect(await athleteState(athlete)).toEqual(before);
  });

  it('answers 401 without a session and 400 to a body that is not a uuid', async () => {
    const athlete = await createAthlete();
    expect((await setLevel(athlete.id, null, levelIds.Iniciante!)).statusCode).toBe(401);
    expect((await setLevel(athlete.id, await caller(['admin']), 'nope')).statusCode).toBe(400);
  });
});

describe('athlete modalities', () => {
  it('adds a modality started today, audited, and refuses it again while open', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const response = await addModality(athlete.id, management, modalityIds.Saltos!);
    expect(response.statusCode).toBe(201);
    expect(response.json<ProfileBody>().modalities).toEqual([
      { id: modalityIds.Saltos, name: 'Saltos', parentId: modalityIds.Campo, startedAt: TODAY },
    ]);
    const [entry] = await auditsFor('athlete', athlete.id, 'athlete.modality_add');
    expect(entry!.actorUserId).toBe(management.userId);
    expect(entry!.changes).toEqual({
      modalityId: { before: null, after: modalityIds.Saltos },
      startedAt: { before: null, after: TODAY },
    });

    const again = await addModality(athlete.id, management, modalityIds.Saltos!);
    expect(again.statusCode).toBe(409);
    expect(again.json<ErrorBody>().error.code).toBe('modality_already_active');
  });

  it('ends a modality keeping its row, audited, and allows starting it again', async () => {
    const athlete = await createAthlete({ modalities: ['Fundo'] });
    const management = await caller(['management']);
    const response = await endModality(athlete.id, management, modalityIds.Fundo!);
    expect(response.statusCode).toBe(200);
    expect(response.json<ProfileBody>().modalities).toEqual([]);
    const rows = await db()
      .select()
      .from(athleteModalities)
      .where(eq(athleteModalities.athleteId, athlete.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ startedAt: '2026-02-01', endedAt: TODAY });
    const [entry] = await auditsFor('athlete', athlete.id, 'athlete.modality_end');
    expect(entry!.changes).toEqual({
      modalityId: { before: modalityIds.Fundo, after: null },
      endedAt: { before: null, after: TODAY },
    });

    const endedAgain = await endModality(athlete.id, management, modalityIds.Fundo!);
    expect(endedAgain.statusCode).toBe(404);
    expect(endedAgain.json<ErrorBody>().error.code).toBe('modality_not_active');

    const restarted = await addModality(athlete.id, management, modalityIds.Fundo!);
    expect(restarted.statusCode).toBe(201);
    const after = await db()
      .select()
      .from(athleteModalities)
      .where(eq(athleteModalities.athleteId, athlete.id));
    expect(after).toHaveLength(2);
  });

  it('answers 400 invalid_modality for an unknown or inactive modality', async () => {
    const athlete = await createAthlete();
    const response = await addModality(athlete.id, await caller(['management']), MISSING_ID);
    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().error.code).toBe('invalid_modality');
  });

  it('answers 403 to the athlete themself and 404 to a guardian of another, changing nothing', async () => {
    const { athlete, self } = await selfAthlete({ modalities: ['Velocidade'] });
    const stranger = await guardianOf(await createAthlete());
    const before = await athleteState(athlete);
    expect((await addModality(athlete.id, self, modalityIds.Saltos!)).statusCode).toBe(403);
    expect((await endModality(athlete.id, self, modalityIds.Velocidade!)).statusCode).toBe(403);
    expect((await addModality(athlete.id, stranger, modalityIds.Saltos!)).statusCode).toBe(404);
    expect((await endModality(athlete.id, stranger, modalityIds.Velocidade!)).statusCode).toBe(404);
    expect(await athleteState(athlete)).toEqual(before);
  });

  it('answers 401 without a session and 400 to ids that are not uuids', async () => {
    const athlete = await createAthlete();
    const admin = await caller(['admin']);
    expect((await addModality(athlete.id, null, modalityIds.Saltos!)).statusCode).toBe(401);
    expect((await endModality(athlete.id, null, modalityIds.Saltos!)).statusCode).toBe(401);
    expect((await addModality(athlete.id, admin, 'nope')).statusCode).toBe(400);
    expect((await endModality(athlete.id, admin, 'nope')).statusCode).toBe(400);
  });
});

describe('PUT /athletes/:id/status', () => {
  it('sets inactive with left_at today, and clears left_at when the athlete returns', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const response = await setStatus(athlete.id, management, 'inactive');
    expect(response.statusCode).toBe(200);
    expect(response.json<unknown>()).toMatchObject({ status: 'inactive', leftAt: TODAY });
    const [entry] = await auditsFor('athlete', athlete.id, 'athlete.status_change');
    expect(entry!.changes).toEqual({
      status: { before: 'active', after: 'inactive' },
      leftAt: { before: null, after: TODAY },
    });

    const back = await setStatus(athlete.id, management, 'active');
    expect(back.json<unknown>()).toMatchObject({ status: 'active', leftAt: null });
  });

  it('sets on_leave without a left_at', async () => {
    const athlete = await createAthlete();
    const response = await setStatus(athlete.id, await caller(['admin']), 'on_leave');
    expect(response.json<unknown>()).toMatchObject({ status: 'on_leave', leftAt: null });
  });

  it('answers 403 to a guardian and 404 to a coach, changing nothing', async () => {
    const athlete = await createAthlete();
    const guardian = await guardianOf(athlete);
    const before = await athleteState(athlete);
    expect((await setStatus(athlete.id, guardian, 'inactive')).statusCode).toBe(403);
    expect((await setStatus(athlete.id, await caller(['coach']), 'inactive')).statusCode).toBe(404);
    expect(await athleteState(athlete)).toEqual(before);
  });

  it('answers 401 without a session and 400 to an unknown status', async () => {
    const athlete = await createAthlete();
    expect((await setStatus(athlete.id, null, 'inactive')).statusCode).toBe(401);
    expect((await setStatus(athlete.id, await caller(['admin']), 'retired')).statusCode).toBe(400);
  });
});

// GET /athletes/:id/history

describe('GET /athletes/:id/history', () => {
  it('lists the athlete, person and guardian-link entries newest first, redacted, nothing else', async () => {
    const athlete = await createAthlete();
    const other = await createAthlete();
    const guardian = await guardianOf(athlete);
    const management = await caller(['management']);

    // A guardian link (as the approval writes it) and a health edit with a redacted field.
    await recordAudit(db(), {
      actor: { userId: management.userId },
      action: 'guardian.link',
      entity: 'athlete_guardian',
      entityId: athlete.id,
      after: { guardianPersonId: guardian.personId, relationship: 'mother', isPrimary: true },
      ip: '10.0.0.9',
    });
    await recordAudit(db(), {
      actor: { userId: management.userId },
      action: 'athlete.health_update',
      entity: 'athlete',
      entityId: athlete.id,
      before: { allergies: null },
      after: { allergies: TRACKED_ALLERGY },
      ip: '10.0.0.9',
      sensitiveFields: ['allergies'],
    });
    await patch(athlete.id, guardian, { phone: '64991234567' });
    await setStatus(athlete.id, management, 'on_leave');
    // Noise: another athlete and the guardian's own person.
    await patch(other.id, management, { phone: '64991234567' });
    await recordAudit(db(), {
      actor: null,
      action: 'person.update',
      entity: 'person',
      entityId: guardian.personId,
      before: { fullName: 'A' },
      after: { fullName: 'B' },
      ip: null,
    });

    const response = await history(athlete.id, management);
    expect(response.statusCode).toBe(200);
    const body = response.json<HistoryBody>();
    expect(body.entries.map((entry: { action: string }) => entry.action)).toEqual([
      'athlete.status_change',
      'person.update',
      'athlete.health_update',
      'guardian.link',
    ]);
    expect(body.nextCursor).toBeNull();
    expect(body.entries[1]).toMatchObject({
      entity: 'person',
      entityId: athlete.personId,
      actor: { userId: guardian.userId, fullName: 'Pessoa de Teste' },
      changes: [{ field: 'phone', kind: 'changed', before: '64988881111', after: '64991234567' }],
    });
    expect(body.entries[2]!.changes).toEqual([{ field: 'allergies', kind: 'redacted' }]);
    expect(response.body).not.toContain(TRACKED_ALLERGY);
    // The client IP is for the admin audit report only.
    expect(body.entries[0]).not.toHaveProperty('ip');
    expect(response.body).not.toContain('10.0.0.9');
  });

  it('pages with a cursor', async () => {
    const athlete = await createAthlete();
    const admin = await caller(['admin']);
    await setStatus(athlete.id, admin, 'on_leave');
    await setStatus(athlete.id, admin, 'active');
    const first = await history(athlete.id, admin, '?limit=1');
    expect(first.json<HistoryBody>().entries).toHaveLength(1);
    expect(first.json<HistoryBody>().entries[0]!.changes).toContainEqual({
      field: 'status',
      kind: 'changed',
      before: 'on_leave',
      after: 'active',
    });
    const cursor = first.json<HistoryBody>().nextCursor as string;
    expect(cursor).toEqual(expect.any(String));
    const second = await history(athlete.id, admin, `?limit=1&cursor=${cursor}`);
    expect(second.json<HistoryBody>().entries[0]!.changes).toContainEqual({
      field: 'status',
      kind: 'changed',
      before: 'active',
      after: 'on_leave',
    });
    expect(second.json<HistoryBody>().nextCursor).toBeNull();
  });

  it('answers 403 to the athlete themself and to a guardian', async () => {
    const { athlete, self } = await selfAthlete();
    const guardian = await guardianOf(athlete);
    expect((await history(athlete.id, self)).statusCode).toBe(403);
    expect((await history(athlete.id, guardian)).statusCode).toBe(403);
  });

  it('answers 404 to a guardian of another athlete and to a coach', async () => {
    const athlete = await createAthlete();
    const stranger = await guardianOf(await createAthlete());
    expect((await history(athlete.id, stranger)).json<unknown>()).toEqual(NOT_FOUND);
    expect((await history(athlete.id, await caller(['coach']))).statusCode).toBe(404);
    expect((await history(MISSING_ID, await caller(['admin']))).statusCode).toBe(404);
  });

  it('answers 401 without a session and 400 to a bad cursor or limit', async () => {
    const athlete = await createAthlete();
    const admin = await caller(['admin']);
    expect((await history(athlete.id, null)).statusCode).toBe(401);
    expect((await history(athlete.id, admin, '?cursor=nope!')).statusCode).toBe(400);
    expect((await history(athlete.id, admin, '?limit=0')).statusCode).toBe(400);
  });
});

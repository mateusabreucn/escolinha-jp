import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import type { StoredRole } from '@escolinha/shared';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ENROLLMENT_TEST_NOW,
  nextCpf,
  TRACKED_ALLERGY,
  TRACKED_INCOME,
  TRACKED_NOTES,
} from '../../../test/helpers/enrollment-forms.js';
import { fixtures, multipartForm, type FormPart } from '../../../test/helpers/files.js';
import { samePicture } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  athleteSocioeconomic,
  auditLogs,
  files,
  people,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';
import { seedCatalogDefaults } from '../catalogs/catalogs.seed.js';

/**
 * The sensitive tiers of an athlete (M4-11, M4-D15): health, socioeconomic data and the photo,
 * each on its own route. The matrix per route: the athlete themself, a linked guardian, the
 * guardian of another athlete, a coach, management, admin and a user with no role.
 */

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const MB = 1024 * 1024;

/** Values sent in the tests' writes: they must reach the database and nothing else. */
const NEW_ALLERGY = 'Alergia-nova-rastreada-camarao';
const NEW_NOTES = 'Nota-nova-rastreada-bronquite';
const NEW_INCOME = 'Renda-nova-rastreada-3-salarios';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
const logLines: string[] = [];

const db = () => connection.db;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  await seedCatalogDefaults(connection.db);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-athletes-sensitive-'));
  app = await buildApp({
    config: testConfig(database.url, {
      storageDriver: 'local',
      localStorageDir: storageDir,
      logLevel: 'debug',
    }),
    db: connection.db,
    now: () => ENROLLMENT_TEST_NOW,
    logStream: new Writable({
      write(chunk: Buffer, _encoding, done) {
        logLines.push(chunk.toString('utf8'));
        done();
      },
    }),
  });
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

async function caller(roles: StoredRole[] = []): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `sensiveis-${counter++}@example.org`,
    password: PASSWORD,
    roles,
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, personId: user.personId, cookie: session.token };
}

let registrationCounter = 7000;

interface TestAthlete {
  id: string;
  personId: string;
}

/**
 * An athlete as the approval stores one, with health and socioeconomic values to look for. With
 * `personId`, a caller's person becomes the athlete (the "self" case).
 */
async function createAthlete(
  options: { personId?: string; socioeconomic?: boolean } = {},
): Promise<TestAthlete> {
  const personValues = {
    fullName: 'Atleta Sensível',
    cpf: nextCpf(),
    birthDate: '2012-05-10',
    sex: 'female' as const,
    phone: '64988881111',
  };
  let personId = options.personId;
  if (personId) {
    await db().update(people).set(personValues).where(eq(people.id, personId));
  } else {
    const [person] = await db().insert(people).values(personValues).returning({ id: people.id });
    personId = person!.id;
  }
  const [athlete] = await db()
    .insert(athletes)
    .values({
      personId,
      registrationNumber: registrationCounter++,
      bloodType: 'O+',
      allergies: TRACKED_ALLERGY,
      medicalNotes: TRACKED_NOTES,
      emergencyContactName: 'Ana',
      emergencyContactPhone: '64977776666',
      imageConsent: true,
      status: 'active',
      enrolledAt: '2026-02-01',
    })
    .returning({ id: athletes.id });
  if (options.socioeconomic !== false) {
    await db()
      .insert(athleteSocioeconomic)
      .values({
        athleteId: athlete!.id,
        familyIncomeRange: TRACKED_INCOME,
        householdSize: 4,
        schoolType: 'public',
        socialProgram: true,
        extra: { origem: 'prefeitura' },
      });
  }
  return { id: athlete!.id, personId };
}

async function linkGuardian(
  athlete: TestAthlete,
  guardian: Caller,
  isPrimary = true,
): Promise<void> {
  await db().insert(athleteGuardians).values({
    athleteId: athlete.id,
    guardianPersonId: guardian.personId,
    relationship: 'mother',
    isPrimary,
  });
}

type Role = 'self' | 'guardian' | 'otherGuardian' | 'coach' | 'management' | 'admin' | 'noRole';

/** A fresh athlete and one caller per role of the matrix. */
async function family(): Promise<{ athlete: TestAthlete; callers: Record<Role, Caller> }> {
  const self = await caller();
  const athlete = await createAthlete({ personId: self.personId });
  const guardian = await caller();
  await linkGuardian(athlete, guardian);
  const otherGuardian = await caller();
  await linkGuardian(await createAthlete(), otherGuardian);
  return {
    athlete,
    callers: {
      self,
      guardian,
      otherGuardian,
      coach: await caller(['coach']),
      management: await caller(['management']),
      admin: await caller(['admin']),
      noRole: await caller(),
    },
  };
}

const ALLOWED: Role[] = ['self', 'guardian', 'management', 'admin'];
/** In M4 coaches see no athlete at all (M4-D7); socioeconomic data never, in any milestone. */
const DENIED: Role[] = ['otherGuardian', 'coach', 'noRole'];

type Method = 'GET' | 'PUT';

function call(method: Method, url: string, who: Caller | null, payload?: unknown) {
  return app.inject({
    method,
    url,
    remoteAddress: '10.129.0.1',
    headers: {
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
    },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

function upload(id: string, who: Caller | null, parts: FormPart[]) {
  const { payload, headers } = multipartForm(parts);
  return app.inject({
    method: 'PUT',
    url: `/api/athletes/${id}/photo`,
    remoteAddress: '10.129.0.1',
    headers: {
      ...headers,
      origin: TEST_APP_URL,
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
    },
    payload,
  });
}

const photoPart = (content: Buffer, filename = 'foto.png'): FormPart => ({
  name: 'photo',
  filename,
  content,
  contentType: 'image/png',
});

const getHealth = (id: string, who: Caller | null) =>
  call('GET', `/api/athletes/${id}/health`, who);
const putHealth = (id: string, who: Caller | null, body: unknown) =>
  call('PUT', `/api/athletes/${id}/health`, who, body);
const getSocioeconomic = (id: string, who: Caller | null) =>
  call('GET', `/api/athletes/${id}/socioeconomic`, who);
const putSocioeconomic = (id: string, who: Caller | null, body: unknown) =>
  call('PUT', `/api/athletes/${id}/socioeconomic`, who, body);
const getPhoto = (id: string, who: Caller | null) => call('GET', `/api/athletes/${id}/photo`, who);

const NOT_FOUND = { error: { code: 'not_found', message: 'Atleta não encontrado.' } };

const HEALTH_BODY = {
  bloodType: 'AB-',
  allergies: NEW_ALLERGY,
  medicalNotes: NEW_NOTES,
  emergencyContactName: 'Carla Souza',
  emergencyContactPhone: '(64) 99999-1234',
};

const SOCIOECONOMIC_BODY = {
  familyIncomeRange: NEW_INCOME,
  householdSize: 5,
  schoolType: 'private',
  socialProgram: false,
};

/** Every row these routes write for one athlete: a refused request must leave it identical. */
async function sensitiveState(athlete: TestAthlete) {
  const [athleteRow] = await db().select().from(athletes).where(eq(athletes.id, athlete.id));
  const [personRow] = await db().select().from(people).where(eq(people.id, athlete.personId));
  const socioeconomicRows = await db()
    .select()
    .from(athleteSocioeconomic)
    .where(eq(athleteSocioeconomic.athleteId, athlete.id));
  const [audits] = await db().select({ total: count() }).from(auditLogs);
  const [fileCount] = await db().select({ total: count() }).from(files);
  return {
    athleteRow,
    personRow,
    socioeconomicRows,
    audits: audits?.total,
    files: fileCount?.total,
  };
}

async function auditsFor(athleteId: string, action: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.entity, 'athlete'),
        eq(auditLogs.entityId, athleteId),
        eq(auditLogs.action, action),
      ),
    )
    .orderBy(asc(auditLogs.id));
}

/** The whole audit table as text, to look for a value anywhere in it. */
async function auditText(): Promise<string> {
  const rows = await db()
    .select({ text: sql<string>`${auditLogs}::text` })
    .from(auditLogs);
  return rows.map((row) => row.text).join('\n');
}

const photoFileIdOf = async (athlete: TestAthlete) => {
  const [row] = await db()
    .select({ photoFileId: people.photoFileId })
    .from(people)
    .where(eq(people.id, athlete.personId));
  return row?.photoFileId ?? null;
};

// Health

describe('GET /athletes/:id/health', () => {
  it.each(ALLOWED)('answers 200 with the health tier to %s', async (role) => {
    const { athlete, callers } = await family();

    const response = await getHealth(athlete.id, callers[role]);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      bloodType: 'O+',
      allergies: TRACKED_ALLERGY,
      medicalNotes: TRACKED_NOTES,
      emergencyContactName: 'Ana',
      emergencyContactPhone: '64977776666',
    });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).not.toContain(TRACKED_INCOME);
  });

  it.each(DENIED)('answers 404 to %s, as for a missing athlete', async (role) => {
    const { athlete, callers } = await family();

    const response = await getHealth(athlete.id, callers[role]);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual(NOT_FOUND);
  });

  it('answers 401 without a session and 404 for an unknown athlete', async () => {
    const { athlete, callers } = await family();
    expect((await getHealth(athlete.id, null)).statusCode).toBe(401);
    const missing = await getHealth(MISSING_ID, callers.admin);
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual(NOT_FOUND);
  });

  it('answers 400 for an id that is not a UUID', async () => {
    const { callers } = await family();
    expect((await getHealth('abc', callers.admin)).statusCode).toBe(400);
  });
});

describe('PUT /athletes/:id/health', () => {
  it.each(ALLOWED)('lets %s replace the health tier', async (role) => {
    const { athlete, callers } = await family();

    const response = await putHealth(athlete.id, callers[role], HEALTH_BODY);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      ...HEALTH_BODY,
      emergencyContactPhone: '64999991234',
    });
    const [row] = await db().select().from(athletes).where(eq(athletes.id, athlete.id));
    expect(row).toMatchObject({
      bloodType: 'AB-',
      allergies: NEW_ALLERGY,
      medicalNotes: NEW_NOTES,
      emergencyContactName: 'Carla Souza',
      emergencyContactPhone: '64999991234',
    });
  });

  it.each(DENIED)('answers 404 to %s and changes nothing', async (role) => {
    const { athlete, callers } = await family();
    const before = await sensitiveState(athlete);

    const response = await putHealth(athlete.id, callers[role], HEALTH_BODY);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual(NOT_FOUND);
    expect(await sensitiveState(athlete)).toEqual(before);
  });

  it('answers 401 without a session and changes nothing', async () => {
    const { athlete } = await family();
    const before = await sensitiveState(athlete);
    expect((await putHealth(athlete.id, null, HEALTH_BODY)).statusCode).toBe(401);
    expect(await sensitiveState(athlete)).toEqual(before);
  });

  it('clears the optional fields with null', async () => {
    const { athlete, callers } = await family();

    const response = await putHealth(athlete.id, callers.guardian, {
      ...HEALTH_BODY,
      bloodType: null,
      allergies: null,
      medicalNotes: '   ',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ bloodType: null, allergies: null, medicalNotes: null });
  });

  it.each([
    ['an unknown blood type', { ...HEALTH_BODY, bloodType: 'C+' }],
    ['a missing field', { bloodType: 'A+', allergies: null, medicalNotes: null }],
    ['an empty emergency contact name', { ...HEALTH_BODY, emergencyContactName: ' ' }],
    ['a short emergency phone', { ...HEALTH_BODY, emergencyContactPhone: '1234' }],
    ['allergies over 2000 characters', { ...HEALTH_BODY, allergies: 'a'.repeat(2001) }],
    ['an unknown field', { ...HEALTH_BODY, familyIncomeRange: 'x' }],
  ])('answers 400 for %s and changes nothing', async (_case, body) => {
    const { athlete, callers } = await family();
    const before = await sensitiveState(athlete);

    const response = await putHealth(athlete.id, callers.management, body);

    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('validation_failed');
    expect(await sensitiveState(athlete)).toEqual(before);
  });

  it('audits athlete.health_update with the health field names only, never their values', async () => {
    const { athlete, callers } = await family();

    await putHealth(athlete.id, callers.guardian, HEALTH_BODY);

    const [entry, ...rest] = await auditsFor(athlete.id, 'athlete.health_update');
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ actorUserId: callers.guardian.userId, ip: '10.129.0.1' });
    expect(entry!.changes).toEqual({
      bloodType: { redacted: true },
      allergies: { redacted: true },
      medicalNotes: { redacted: true },
      emergencyContactName: { before: 'Ana', after: 'Carla Souza' },
      emergencyContactPhone: { before: '64977776666', after: '64999991234' },
    });
    const everything = await auditText();
    for (const value of [NEW_ALLERGY, NEW_NOTES, TRACKED_ALLERGY, TRACKED_NOTES, 'AB-']) {
      expect(everything).not.toContain(value);
    }
    expect(logLines.join('')).not.toContain(NEW_ALLERGY);
  });

  it('writes no audit entry when nothing changes', async () => {
    const { athlete, callers } = await family();
    const before = await sensitiveState(athlete);

    const response = await putHealth(athlete.id, callers.self, {
      bloodType: 'O+',
      allergies: TRACKED_ALLERGY,
      medicalNotes: TRACKED_NOTES,
      emergencyContactName: 'Ana',
      emergencyContactPhone: '64977776666',
    });

    expect(response.statusCode).toBe(200);
    expect(await sensitiveState(athlete)).toEqual(before);
  });
});

// Socioeconomic

describe('GET /athletes/:id/socioeconomic', () => {
  it.each(ALLOWED)('answers 200 with the socioeconomic tier to %s', async (role) => {
    const { athlete, callers } = await family();

    const response = await getSocioeconomic(athlete.id, callers[role]);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      familyIncomeRange: TRACKED_INCOME,
      householdSize: 4,
      schoolType: 'public',
      socialProgram: true,
    });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).not.toContain(TRACKED_ALLERGY);
    // `extra` waits for the prefecture model (M4-D17): never returned in M4.
    expect(response.body).not.toContain('prefeitura');
  });

  it.each(DENIED)('answers 404 to %s, as for a missing athlete', async (role) => {
    const { athlete, callers } = await family();

    const response = await getSocioeconomic(athlete.id, callers[role]);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual(NOT_FOUND);
  });

  it('answers a coach who is also a linked guardian as a guardian, and only for that athlete', async () => {
    const { athlete } = await family();
    const coach = await caller(['coach']);
    await linkGuardian(athlete, coach, false);
    const other = await createAthlete();

    expect((await getSocioeconomic(athlete.id, coach)).statusCode).toBe(200);
    const denied = await getSocioeconomic(other.id, coach);
    expect(denied.statusCode).toBe(404);
    expect(denied.body).not.toContain(TRACKED_INCOME);
  });

  it('answers 401 without a session', async () => {
    const { athlete } = await family();
    expect((await getSocioeconomic(athlete.id, null)).statusCode).toBe(401);
  });

  it('answers every field as null when the athlete has no socioeconomic row', async () => {
    const athlete = await createAthlete({ socioeconomic: false });
    const management = await caller(['management']);

    const response = await getSocioeconomic(athlete.id, management);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      familyIncomeRange: null,
      householdSize: null,
      schoolType: null,
      socialProgram: null,
    });
  });
});

describe('PUT /athletes/:id/socioeconomic', () => {
  it.each(ALLOWED)('lets %s replace the four fields, leaving extra untouched', async (role) => {
    const { athlete, callers } = await family();

    const response = await putSocioeconomic(athlete.id, callers[role], SOCIOECONOMIC_BODY);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(SOCIOECONOMIC_BODY);
    const [row] = await db()
      .select()
      .from(athleteSocioeconomic)
      .where(eq(athleteSocioeconomic.athleteId, athlete.id));
    expect(row).toMatchObject({ ...SOCIOECONOMIC_BODY, extra: { origem: 'prefeitura' } });
  });

  it.each(DENIED)('answers 404 to %s and changes nothing', async (role) => {
    const { athlete, callers } = await family();
    const before = await sensitiveState(athlete);

    const response = await putSocioeconomic(athlete.id, callers[role], SOCIOECONOMIC_BODY);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual(NOT_FOUND);
    expect(await sensitiveState(athlete)).toEqual(before);
  });

  it('answers 401 without a session and changes nothing', async () => {
    const { athlete } = await family();
    const before = await sensitiveState(athlete);
    expect((await putSocioeconomic(athlete.id, null, SOCIOECONOMIC_BODY)).statusCode).toBe(401);
    expect(await sensitiveState(athlete)).toEqual(before);
  });

  it('creates the row when the athlete has none', async () => {
    const athlete = await createAthlete({ socioeconomic: false });
    const admin = await caller(['admin']);

    const response = await putSocioeconomic(athlete.id, admin, SOCIOECONOMIC_BODY);

    expect(response.statusCode).toBe(200);
    const rows = await db()
      .select()
      .from(athleteSocioeconomic)
      .where(eq(athleteSocioeconomic.athleteId, athlete.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ...SOCIOECONOMIC_BODY, extra: null });
  });

  it('clears every field with null', async () => {
    const { athlete, callers } = await family();
    const cleared = {
      familyIncomeRange: null,
      householdSize: null,
      schoolType: '',
      socialProgram: null,
    };

    const response = await putSocioeconomic(athlete.id, callers.self, cleared);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ...cleared, schoolType: null });
  });

  it.each([
    ['a household of 0', { ...SOCIOECONOMIC_BODY, householdSize: 0 }],
    ['a household of 31', { ...SOCIOECONOMIC_BODY, householdSize: 31 }],
    ['a fractional household', { ...SOCIOECONOMIC_BODY, householdSize: 2.5 }],
    [
      'an income range over 100 characters',
      { ...SOCIOECONOMIC_BODY, familyIncomeRange: 'a'.repeat(101) },
    ],
    ['a missing field', { familyIncomeRange: null, householdSize: null, schoolType: null }],
    ['the extra field', { ...SOCIOECONOMIC_BODY, extra: { a: 1 } }],
  ])('answers 400 for %s and changes nothing', async (_case, body) => {
    const { athlete, callers } = await family();
    const before = await sensitiveState(athlete);

    const response = await putSocioeconomic(athlete.id, callers.management, body);

    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('validation_failed');
    expect(await sensitiveState(athlete)).toEqual(before);
  });

  it('audits athlete.socioeconomic_update with field names only, never their values', async () => {
    const { athlete, callers } = await family();

    await putSocioeconomic(athlete.id, callers.self, SOCIOECONOMIC_BODY);

    const [entry, ...rest] = await auditsFor(athlete.id, 'athlete.socioeconomic_update');
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ actorUserId: callers.self.userId });
    expect(entry!.changes).toEqual({
      familyIncomeRange: { redacted: true },
      householdSize: { redacted: true },
      schoolType: { redacted: true },
      socialProgram: { redacted: true },
    });
    const everything = await auditText();
    for (const value of [NEW_INCOME, TRACKED_INCOME, 'private']) {
      expect(everything).not.toContain(value);
    }
    expect(logLines.join('')).not.toContain(NEW_INCOME);
  });

  it('writes no audit entry when nothing changes', async () => {
    const { athlete, callers } = await family();
    const before = await sensitiveState(athlete);

    const response = await putSocioeconomic(athlete.id, callers.guardian, {
      familyIncomeRange: TRACKED_INCOME,
      householdSize: 4,
      schoolType: 'public',
      socialProgram: true,
    });

    expect(response.statusCode).toBe(200);
    expect(await sensitiveState(athlete)).toEqual(before);
  });
});

// Photo

describe('PUT /athletes/:id/photo', () => {
  it.each(ALLOWED)('lets %s set the photo, stored as a checked athlete_photo', async (role) => {
    const { athlete, callers } = await family();

    const response = await upload(athlete.id, callers[role], [photoPart(fixtures.png())]);

    expect(response.statusCode).toBe(204);
    const photoFileId = await photoFileIdOf(athlete);
    expect(photoFileId).not.toBeNull();
    const [file] = await db().select().from(files).where(eq(files.id, photoFileId!));
    expect(file).toMatchObject({
      kind: 'athlete_photo',
      mimeType: 'image/png',
      originalName: 'foto.png',
      uploadedBy: callers[role].userId,
      isPublic: false,
    });
  });

  it.each(DENIED)('answers 404 to %s and stores nothing', async (role) => {
    const { athlete, callers } = await family();
    const before = await sensitiveState(athlete);

    const response = await upload(athlete.id, callers[role], [photoPart(fixtures.png())]);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual(NOT_FOUND);
    expect(await sensitiveState(athlete)).toEqual(before);
  });

  it('answers 401 without a session and stores nothing', async () => {
    const { athlete } = await family();
    const before = await sensitiveState(athlete);
    expect((await upload(athlete.id, null, [photoPart(fixtures.png())])).statusCode).toBe(401);
    expect(await sensitiveState(athlete)).toEqual(before);
  });

  it.each([
    ['a PDF', fixtures.pdf(), 'file_type_not_allowed'],
    ['an HTML page renamed .png', fixtures.html(), 'file_type_not_allowed'],
    ['bytes of no known type', fixtures.random(2048), 'file_type_not_allowed'],
    [
      'a PNG of 5 MB + 1 byte',
      Buffer.concat([fixtures.png(), fixtures.random(5 * MB)]),
      'file_too_large',
    ],
  ])('refuses %s with 400 and stores nothing', async (_case, content, code) => {
    const { athlete, callers } = await family();
    const before = await sensitiveState(athlete);

    const response = await upload(athlete.id, callers.guardian, [photoPart(content)]);

    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { code: string } }>().error.code).toBe(code);
    expect(await sensitiveState(athlete)).toEqual(before);
  });

  it('refuses a body with no photo part, another part, or not multipart at all', async () => {
    const { athlete, callers } = await family();
    const before = await sensitiveState(athlete);

    const noFile = await upload(athlete.id, callers.management, [{ name: 'note', value: 'oi' }]);
    const wrongName = await upload(athlete.id, callers.management, [
      { name: 'file', filename: 'foto.png', content: fixtures.png() },
    ]);
    const twoFiles = await upload(athlete.id, callers.management, [
      photoPart(fixtures.png()),
      photoPart(fixtures.png(), 'outra.png'),
    ]);
    const json = await call('PUT', `/api/athletes/${athlete.id}/photo`, callers.management, {
      photo: 'x',
    });

    for (const response of [noFile, wrongName, twoFiles, json]) {
      expect(response.statusCode).toBe(400);
      expect(response.json<{ error: { code: string; message: string } }>().error).toEqual({
        code: 'invalid_photo',
        message: 'Envie uma foto em JPEG, PNG ou WEBP.',
      });
    }
    expect(await sensitiveState(athlete)).toEqual(before);
  });

  it('answers 400 validation_failed for an id that is not a UUID', async () => {
    const { callers } = await family();
    const response = await upload('abc', callers.admin, [photoPart(fixtures.png())]);
    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('validation_failed');
  });

  it('keeps the old file when a new photo replaces it, and audits athlete.photo_update', async () => {
    const { athlete, callers } = await family();

    await upload(athlete.id, callers.self, [photoPart(fixtures.png())]);
    const first = await photoFileIdOf(athlete);
    await upload(athlete.id, callers.management, [photoPart(fixtures.jpeg(), 'nova.jpg')]);
    const second = await photoFileIdOf(athlete);

    expect(second).not.toBe(first);
    expect(await db().select().from(files).where(eq(files.id, first!))).toHaveLength(1);
    const entries = await auditsFor(athlete.id, 'athlete.photo_update');
    expect(entries.map((entry) => entry.changes)).toEqual([
      { photoFileId: { before: null, after: first } },
      { photoFileId: { before: first, after: second } },
    ]);
    expect(entries.map((entry) => entry.actorUserId)).toEqual([
      callers.self.userId,
      callers.management.userId,
    ]);
  });
});

/** The global cap on photos read at the same time (see MAX_CONCURRENT_PHOTO_UPLOADS). */
const PHOTO_CAPACITY = 3;

/**
 * A photo upload whose body stops in the middle of its file until the test releases it, as a slow
 * phone upload would. `reading` resolves when the API starts reading the body, which it only does
 * after the permission check and a free slot; it rejects if the API answers before reading.
 */
function stalledUpload(id: string, who: Caller, content = fixtures.png()) {
  const { payload, headers } = multipartForm([
    photoPart(Buffer.concat([content, Buffer.alloc(2000, 0)])),
  ]);
  const splitAt = payload.length - 500;
  let markStarted: () => void = () => undefined;
  const started = new Promise<void>((resolve) => (markStarted = resolve));
  let first = true;
  const stream = new Readable({
    read() {
      if (!first) return;
      first = false;
      this.push(payload.subarray(0, splitAt));
      markStarted();
    },
  });
  const response = app.inject({
    method: 'PUT',
    url: `/api/athletes/${id}/photo`,
    remoteAddress: '10.129.0.1',
    headers: { ...headers, origin: TEST_APP_URL, cookie: `${COOKIE}=${who.cookie}` },
    payload: stream,
  });
  const answeredEarly = response.then((early) => {
    throw new Error(`answered ${early.statusCode} before reading the body`);
  });
  return {
    reading: Promise.race([started, answeredEarly]),
    finish() {
      stream.push(payload.subarray(splitAt));
      stream.push(null);
      return response;
    },
    abort() {
      stream.destroy(new Error('the phone lost its connection'));
      return response.then(
        () => undefined,
        () => undefined,
      );
    },
  };
}

describe('PUT /athletes/:id/photo under concurrent uploads', () => {
  const RATE_LIMITED = {
    error: {
      code: 'rate_limited',
      message: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
    },
  };

  it(`reads at most ${PHOTO_CAPACITY} photos at once and answers 429 to the next`, async () => {
    const { athlete, callers } = await family();
    const stalled = Array.from({ length: PHOTO_CAPACITY }, () =>
      stalledUpload(athlete.id, callers.guardian),
    );
    await Promise.all(stalled.map((upload) => upload.reading));
    const before = await sensitiveState(athlete);

    const extra = await upload(athlete.id, callers.management, [photoPart(fixtures.png())]);
    expect(extra.statusCode).toBe(429);
    expect(extra.json()).toEqual(RATE_LIMITED);
    // The permission comes first: a caller who may not see the athlete still gets 404.
    const denied = await upload(athlete.id, callers.otherGuardian, [photoPart(fixtures.png())]);
    expect(denied.statusCode).toBe(404);
    expect(await sensitiveState(athlete)).toEqual(before);

    const finished = await Promise.all(stalled.map((upload) => upload.finish()));
    expect(finished.map((response) => response.statusCode)).toEqual([204, 204, 204]);
    expect((await upload(athlete.id, callers.self, [photoPart(fixtures.png())])).statusCode).toBe(
      204,
    );
  });

  it('frees the slot when a stalled upload is refused or aborted', async () => {
    const { athlete, callers } = await family();
    const refused = stalledUpload(athlete.id, callers.self, fixtures.pdf());
    const aborted = stalledUpload(athlete.id, callers.self);
    const kept = stalledUpload(athlete.id, callers.self);
    await Promise.all([refused.reading, aborted.reading, kept.reading]);
    expect((await upload(athlete.id, callers.admin, [photoPart(fixtures.png())])).statusCode).toBe(
      429,
    );

    expect((await refused.finish()).statusCode).toBe(400);
    await aborted.abort();
    const afterFree = await Promise.all([
      upload(athlete.id, callers.admin, [photoPart(fixtures.png())]),
      upload(athlete.id, callers.admin, [photoPart(fixtures.png())]),
    ]);
    expect(afterFree.map((response) => response.statusCode)).toEqual([204, 204]);
    expect((await kept.finish()).statusCode).toBe(204);
  });
});

describe('GET /athletes/:id/photo', () => {
  async function withPhoto() {
    const setup = await family();
    const response = await upload(setup.athlete.id, setup.callers.management, [
      photoPart(fixtures.png()),
    ]);
    expect(response.statusCode).toBe(204);
    return setup;
  }

  it.each(ALLOWED)('streams the photo to %s with the file headers', async (role) => {
    const { athlete, callers } = await withPhoto();

    const response = await getPhoto(athlete.id, callers[role]);

    expect(response.statusCode).toBe(200);
    const [stored] = await db()
      .select({ storageKey: files.storageKey })
      .from(files)
      .innerJoin(people, eq(people.photoFileId, files.id))
      .where(eq(people.id, athlete.personId));
    const object = await readFile(join(storageDir, stored!.storageKey));
    expect(response.rawPayload.equals(object)).toBe(true);
    expect(await samePicture(response.rawPayload, fixtures.png())).toBe(true);
    expect(response.headers['content-type']).toBe('image/png');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers['content-disposition']).toMatch(/^inline/);
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
  });

  it.each(DENIED)('answers 404 to %s for an athlete they cannot see', async (role) => {
    const { athlete, callers } = await withPhoto();

    const response = await getPhoto(athlete.id, callers[role]);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual(NOT_FOUND);
  });

  it('answers 404 photo_not_found when the athlete has no photo', async () => {
    const { athlete, callers } = await family();

    const response = await getPhoto(athlete.id, callers.guardian);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: 'photo_not_found', message: 'Este atleta ainda não tem foto.' },
    });
  });

  it('answers 401 without a session and 404 for an unknown athlete', async () => {
    const { athlete, callers } = await withPhoto();
    expect((await getPhoto(athlete.id, null)).statusCode).toBe(401);
    expect((await getPhoto(MISSING_ID, callers.admin)).json()).toEqual(NOT_FOUND);
  });
});

// The other routes stay free of the sensitive tiers (M4-D15)

describe('the profile routes and the list', () => {
  const SENSITIVE_KEYS = [
    'bloodType',
    'allergies',
    'medicalNotes',
    'familyIncomeRange',
    'householdSize',
    'schoolType',
    'socialProgram',
    'photoFileId',
  ];

  function expectNoSensitiveData(body: string) {
    for (const value of [TRACKED_ALLERGY, TRACKED_NOTES, TRACKED_INCOME]) {
      expect(body).not.toContain(value);
    }
    for (const key of SENSITIVE_KEYS) expect(body).not.toContain(`"${key}"`);
  }

  it('GET /athletes/:id returns no health, socioeconomic or photo field to anyone', async () => {
    const { athlete, callers } = await family();
    for (const role of ALLOWED) {
      const response = await call('GET', `/api/athletes/${athlete.id}`, callers[role]);
      expect(response.statusCode).toBe(200);
      expectNoSensitiveData(response.body);
    }
  });

  it('PATCH /athletes/:id answers without them and refuses to write them', async () => {
    const { athlete, callers } = await family();
    const patch = (body: unknown) =>
      app.inject({
        method: 'PATCH',
        url: `/api/athletes/${athlete.id}`,
        headers: { origin: TEST_APP_URL, cookie: `${COOKIE}=${callers.management.cookie}` },
        payload: body as Record<string, unknown>,
      });

    const ok = await patch({ phone: '64991234567' });
    expect(ok.statusCode).toBe(200);
    expectNoSensitiveData(ok.body);
    expect((await patch({ allergies: 'x' })).statusCode).toBe(400);
    expect((await patch({ householdSize: 3 })).statusCode).toBe(400);
  });

  it('GET /athletes returns no health, socioeconomic or photo field', async () => {
    await family();
    const management = await caller(['management']);

    const response = await call('GET', '/api/athletes?search=Sens%C3%ADvel', management);

    expect(response.statusCode).toBe(200);
    expect(response.json<{ total: number }>().total).toBeGreaterThan(0);
    expectNoSensitiveData(response.body);
  });

  it('the health route returns no socioeconomic field and the reverse', async () => {
    const { athlete, callers } = await family();
    const health = await getHealth(athlete.id, callers.admin);
    const socioeconomic = await getSocioeconomic(athlete.id, callers.admin);
    expect(Object.keys(health.json<object>())).not.toContain('familyIncomeRange');
    expect(Object.keys(socioeconomic.json<object>())).not.toContain('allergies');
  });
});

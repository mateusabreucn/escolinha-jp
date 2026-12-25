import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { StoredRole } from '@escolinha/shared';
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ENROLLMENT_TEST_NOW, nextCpf } from '../../../test/helpers/enrollment-forms.js';
import { fixtures, multipartForm, type FormPart } from '../../../test/helpers/files.js';
import { leakyPhoto } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteDocuments,
  athleteGuardians,
  athletes,
  auditLogs,
  documentTypes,
  emailOutbox,
  enrollments,
  files,
  people,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';

/**
 * The athlete's digital folder (M4-16): the folder, versioned uploads, downloads, the review
 * queue, approval and the resubmission request with its email (M4-D20). The matrix per route:
 * the athlete themself, a linked guardian, the guardian of another athlete, a coach, management,
 * admin and a user with no role.
 */

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const MB = 1024 * 1024;
/** Today in Rio Verde on the test clock (2026-11-25 at noon). */
const TODAY = '2026-11-25';
/** A reviewer's note the tests look for: it must never reach an email. */
const TRACKED_NOTE = 'Nota-rastreada-foto-ilegivel';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
/** The same database, on a clock where it is still 25 November in Rio Verde but 26 in UTC. */
let lateApp: FastifyInstance;
let storageDir: string;

const db = () => connection.db;

interface TypeRef {
  id: string;
  name: string;
}

/** The document types of this file; the folder lists every active one, so they are fixed here. */
const types = {} as Record<'identity' | 'guardian' | 'medical' | 'inactive', TypeRef>;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-documents-'));
  const config = testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir });
  app = await buildApp({ config, db: connection.db, now: () => ENROLLMENT_TEST_NOW });
  lateApp = await buildApp({
    config,
    db: connection.db,
    now: () => new Date('2026-11-26T02:30:00Z'),
  });
  const rows = await db()
    .insert(documentTypes)
    .values([
      {
        name: 'Documento de identidade',
        requirement: 'enrollment',
        minorsOnly: false,
        validityMonths: null,
      },
      {
        name: 'Documento do responsável',
        requirement: 'enrollment',
        minorsOnly: true,
        validityMonths: null,
      },
      {
        name: 'Atestado médico',
        requirement: 'competition',
        minorsOnly: false,
        validityMonths: 12,
      },
      { name: 'Tipo desativado', requirement: 'optional', minorsOnly: false, active: false },
    ])
    .returning({ id: documentTypes.id, name: documentTypes.name });
  types.identity = rows[0]!;
  types.guardian = rows[1]!;
  types.medical = rows[2]!;
  types.inactive = rows[3]!;
});

afterAll(async () => {
  await lateApp.close();
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

// Callers and fixtures

interface Caller {
  userId: string;
  personId: string;
  email: string;
  cookie: string;
}

let counter = 0;

async function caller(
  roles: StoredRole[] = [],
  status: 'active' | 'invited' | 'inactive' = 'active',
  fullName = 'Pessoa de Teste',
): Promise<Caller> {
  const email = `documentos-${counter++}@example.org`;
  const user = await createTestUser(db(), {
    email,
    fullName,
    ...(status === 'invited' ? {} : { password: PASSWORD }),
    status,
    roles,
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, personId: user.personId, email, cookie: session.token };
}

let registrationCounter = 9000;

interface TestAthlete {
  id: string;
  personId: string;
}

const MINOR_BIRTH_DATE = '2012-05-10';
const ADULT_BIRTH_DATE = '1990-03-01';

async function createAthlete(
  options: { personId?: string; birthDate?: string | null } = {},
): Promise<TestAthlete> {
  const personValues = {
    fullName: 'Atleta da Pasta',
    cpf: nextCpf(),
    birthDate: options.birthDate === undefined ? MINOR_BIRTH_DATE : options.birthDate,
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
    .values({ personId, registrationNumber: registrationCounter++, enrolledAt: '2026-02-01' })
    .returning({ id: athletes.id });
  return { id: athlete!.id, personId };
}

async function linkGuardian(
  athlete: TestAthlete,
  guardian: { personId: string },
  isPrimary = true,
) {
  await db().insert(athleteGuardians).values({
    athleteId: athlete.id,
    guardianPersonId: guardian.personId,
    relationship: 'mother',
    isPrimary,
  });
}

type Role = 'self' | 'guardian' | 'otherGuardian' | 'coach' | 'management' | 'admin' | 'noRole';

/** A fresh athlete (a minor unless told otherwise) and one caller per role of the matrix. */
async function family(birthDate: string = MINOR_BIRTH_DATE) {
  const self = await caller();
  const athlete = await createAthlete({ personId: self.personId, birthDate });
  const guardian = await caller();
  await linkGuardian(athlete, guardian);
  const otherGuardian = await caller();
  await linkGuardian(await createAthlete(), otherGuardian);
  const callers: Record<Role, Caller> = {
    self,
    guardian,
    otherGuardian,
    coach: await caller(['coach']),
    management: await caller(['management']),
    admin: await caller(['admin']),
    noRole: await caller(),
  };
  return { athlete, callers };
}

/** May see and upload to the folder (M4 spec §4.2). */
const FAMILY_AND_STAFF: Role[] = ['self', 'guardian', 'management', 'admin'];
/** May not even learn the athlete exists: 404. Coaches get nothing in M4 (M4-D7). */
const OUTSIDERS: Role[] = ['otherGuardian', 'coach', 'noRole'];
/** May not review: 403 (the review routes span every athlete, so there is nothing to hide). */
const NOT_REVIEWERS: Role[] = ['self', 'guardian', 'otherGuardian', 'coach', 'noRole'];

function call(
  method: 'GET' | 'POST',
  url: string,
  who: Caller | null,
  payload?: unknown,
  target: FastifyInstance = app,
) {
  return target.inject({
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

function upload(athleteId: string, who: Caller | null, parts: FormPart[]) {
  const { payload, headers } = multipartForm(parts);
  return app.inject({
    method: 'POST',
    url: `/api/athletes/${athleteId}/documents`,
    remoteAddress: '10.129.0.1',
    headers: {
      ...headers,
      origin: TEST_APP_URL,
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
    },
    payload,
  });
}

const typePart = (id: string): FormPart => ({ name: 'documentTypeId', value: id });
const filePart = (content: Buffer, filename = 'documento.pdf'): FormPart => ({
  name: 'file',
  filename,
  content,
  contentType: 'application/pdf',
});

/** Uploads one document and returns the new version's body. */
async function uploadDocument(
  athleteId: string,
  who: Caller,
  typeId: string,
  content: Buffer = fixtures.pdf(),
) {
  const response = await upload(athleteId, who, [typePart(typeId), filePart(content)]);
  expect(response.statusCode).toBe(201);
  return response.json<DocumentVersionBody>();
}

interface DocumentVersionBody {
  id: string;
  documentTypeId: string;
  version: number;
  status: string;
  expiresAt: string | null;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  fromEnrollment: boolean;
  reviewedAt: string | null;
  reviewNote: string | null;
}

interface FolderBody {
  athleteId: string;
  minor: boolean;
  types: {
    documentType: {
      id: string;
      name: string;
      requirement: string;
      minorsOnly: boolean;
      validityMonths: number | null;
    };
    status: string;
    current: DocumentVersionBody | null;
    previousVersions: DocumentVersionBody[];
  }[];
}

const getFolder = (athleteId: string, who: Caller | null, target = app) =>
  call('GET', `/api/athletes/${athleteId}/documents`, who, undefined, target);
const getFile = (documentId: string, who: Caller | null) =>
  call('GET', `/api/documents/${documentId}/file`, who);
const getQueue = (who: Caller | null, query = '') =>
  call('GET', `/api/documents/review-queue${query}`, who);
const approve = (documentId: string, who: Caller | null, target = app) =>
  call('POST', `/api/documents/${documentId}/approve`, who, undefined, target);
const requestResubmission = (documentId: string, who: Caller | null, body: unknown) =>
  call('POST', `/api/documents/${documentId}/request-resubmission`, who, body);

const ATHLETE_NOT_FOUND = { error: { code: 'not_found', message: 'Atleta não encontrado.' } };
const DOCUMENT_NOT_FOUND = {
  error: { code: 'document_not_found', message: 'Documento não encontrado.' },
};
const FORBIDDEN = { error: { code: 'forbidden', message: 'Você não tem permissão para isso.' } };

/** Every row these routes write: a refused request must leave all of it identical. */
async function documentsState() {
  const documentRows = await db().select().from(athleteDocuments).orderBy(asc(athleteDocuments.id));
  const [audits] = await db().select({ total: count() }).from(auditLogs);
  const [fileCount] = await db().select({ total: count() }).from(files);
  const [emails] = await db().select({ total: count() }).from(emailOutbox);
  return {
    documentRows,
    audits: audits?.total,
    files: fileCount?.total,
    emails: emails?.total,
  };
}

async function auditsOf(documentId: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'athlete_document'), eq(auditLogs.entityId, documentId)))
    .orderBy(asc(auditLogs.createdAt), asc(auditLogs.id));
}

async function documentRow(documentId: string) {
  const [row] = await db()
    .select()
    .from(athleteDocuments)
    .where(eq(athleteDocuments.id, documentId));
  return row!;
}

const folderEntry = (folder: FolderBody, typeId: string) =>
  folder.types.find((entry) => entry.documentType.id === typeId);

// Folder

describe('GET /athletes/:id/documents', () => {
  it('lists every active type for a minor (minors-only included) by requirement, then name', async () => {
    const { athlete, callers } = await family();

    const response = await getFolder(athlete.id, callers.guardian);

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({
      athleteId: athlete.id,
      minor: true,
      types: [
        {
          documentType: {
            id: types.identity.id,
            name: 'Documento de identidade',
            requirement: 'enrollment',
            minorsOnly: false,
            validityMonths: null,
          },
          status: 'missing',
          current: null,
          previousVersions: [],
        },
        {
          documentType: {
            id: types.guardian.id,
            name: 'Documento do responsável',
            requirement: 'enrollment',
            minorsOnly: true,
            validityMonths: null,
          },
          status: 'missing',
          current: null,
          previousVersions: [],
        },
        {
          documentType: {
            id: types.medical.id,
            name: 'Atestado médico',
            requirement: 'competition',
            minorsOnly: false,
            validityMonths: 12,
          },
          status: 'missing',
          current: null,
          previousVersions: [],
        },
      ],
    });
  });

  it('leaves the minors-only type out for an adult', async () => {
    const { athlete, callers } = await family(ADULT_BIRTH_DATE);

    const folder = (await getFolder(athlete.id, callers.self)).json<FolderBody>();

    expect(folder.minor).toBe(false);
    expect(folder.types.map((entry) => entry.documentType.id)).toEqual([
      types.identity.id,
      types.medical.id,
    ]);
  });

  it('treats an athlete with no stored birth date as a minor', async () => {
    const { athlete, callers } = await family();
    await db().update(people).set({ birthDate: null }).where(eq(people.id, athlete.personId));

    const folder = (await getFolder(athlete.id, callers.management)).json<FolderBody>();

    expect(folder.minor).toBe(true);
    expect(folderEntry(folder, types.guardian.id)).toBeDefined();
  });

  it('decides "minor" on today in Rio Verde, not in UTC', async () => {
    // 18 on 26 November: still 17 at 23:30 on the 25th in Rio Verde (02:30 UTC on the 26th).
    const { athlete, callers } = await family('2008-11-26');

    const folder = (await getFolder(athlete.id, callers.admin, lateApp)).json<FolderBody>();

    expect(folder.minor).toBe(true);
    expect(folderEntry(folder, types.guardian.id)).toBeDefined();
  });

  it('shows the latest version with its status and the older ones, newest first', async () => {
    const { athlete, callers } = await family();
    const first = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    const rejected = await requestResubmission(first.id, callers.management, {
      note: TRACKED_NOTE,
    });
    expect(rejected.statusCode).toBe(200);
    const second = await uploadDocument(athlete.id, callers.self, types.identity.id);
    const medical = await uploadDocument(athlete.id, callers.self, types.medical.id);
    expect((await approve(medical.id, callers.admin)).statusCode).toBe(200);

    const folder = (await getFolder(athlete.id, callers.guardian)).json<FolderBody>();

    const identity = folderEntry(folder, types.identity.id)!;
    expect(identity.status).toBe('pending');
    expect(identity.current).toMatchObject({ id: second.id, version: 2, status: 'pending' });
    expect(identity.previousVersions).toEqual([
      expect.objectContaining({
        id: first.id,
        version: 1,
        status: 'resubmit_requested',
        reviewNote: TRACKED_NOTE,
      }),
    ]);
    const medicalEntry = folderEntry(folder, types.medical.id)!;
    expect(medicalEntry.status).toBe('approved');
    expect(medicalEntry.current).toMatchObject({ status: 'approved', expiresAt: '2027-11-25' });
    expect(folderEntry(folder, types.guardian.id)!.status).toBe('missing');
  });

  it('shows resubmit_requested and, once its expiry has passed, expired', async () => {
    const { athlete, callers } = await family();
    const identity = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    await requestResubmission(identity.id, callers.management, { note: 'Ilegível' });
    const medical = await uploadDocument(athlete.id, callers.guardian, types.medical.id);
    await approve(medical.id, callers.management);
    await db()
      .update(athleteDocuments)
      .set({ expiresAt: '2026-11-24' })
      .where(eq(athleteDocuments.id, medical.id));

    const folder = (await getFolder(athlete.id, callers.guardian)).json<FolderBody>();

    expect(folderEntry(folder, types.identity.id)!.status).toBe('resubmit_requested');
    expect(folderEntry(folder, types.medical.id)!.status).toBe('expired');
    expect(folderEntry(folder, types.medical.id)!.current).toMatchObject({
      status: 'approved',
      expiresAt: '2026-11-24',
    });

    await db()
      .update(athleteDocuments)
      .set({ expiresAt: TODAY })
      .where(eq(athleteDocuments.id, medical.id));
    const onTheDay = (await getFolder(athlete.id, callers.guardian)).json<FolderBody>();
    expect(folderEntry(onTheDay, types.medical.id)!.status).toBe('approved');
  });

  it('shows version 1 created by the enrollment approval (DEV-127) as pending', async () => {
    const { athlete, callers } = await family();
    const uploaded = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    const [enrollment] = await db()
      .insert(enrollments)
      .values({
        protocol: `INS-2026-D${counter++}`,
        status: 'approved',
        formData: {},
        submittedAt: new Date('2026-11-20T12:00:00Z'),
        athleteId: athlete.id,
      })
      .returning({ id: enrollments.id });
    const [fromApproval] = await db()
      .insert(athleteDocuments)
      .values({
        athleteId: athlete.id,
        enrollmentId: enrollment!.id,
        documentTypeId: types.guardian.id,
        fileId: (await documentRow(uploaded.id)).fileId,
        version: 1,
        status: 'pending',
        uploadedBy: null,
      })
      .returning({ id: athleteDocuments.id });

    const folder = (await getFolder(athlete.id, callers.self)).json<FolderBody>();

    expect(folderEntry(folder, types.guardian.id)).toMatchObject({
      status: 'pending',
      current: { id: fromApproval!.id, version: 1, status: 'pending', fromEnrollment: true },
    });
    expect(folderEntry(folder, types.identity.id)!.current!.fromEnrollment).toBe(false);
    expect((await getFile(fromApproval!.id, callers.guardian)).statusCode).toBe(200);
  });

  it('leaves out an inactive type even when the athlete has a version of it', async () => {
    const { athlete, callers } = await family();
    const uploaded = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    await db()
      .insert(athleteDocuments)
      .values({
        athleteId: athlete.id,
        documentTypeId: types.inactive.id,
        fileId: (await documentRow(uploaded.id)).fileId,
        version: 1,
      });

    const folder = (await getFolder(athlete.id, callers.admin)).json<FolderBody>();

    expect(folderEntry(folder, types.inactive.id)).toBeUndefined();
  });

  it.each(FAMILY_AND_STAFF)('answers 200 to %s', async (role) => {
    const { athlete, callers } = await family();
    expect((await getFolder(athlete.id, callers[role])).statusCode).toBe(200);
  });

  it.each(OUTSIDERS)('answers 404 to %s', async (role) => {
    const { athlete, callers } = await family();
    const response = await getFolder(athlete.id, callers[role]);
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual(ATHLETE_NOT_FOUND);
  });

  it('answers 401 without a session, 404 for an unknown athlete, 400 for a bad id', async () => {
    const { athlete, callers } = await family();
    expect((await getFolder(athlete.id, null)).statusCode).toBe(401);
    expect((await getFolder(MISSING_ID, callers.admin)).json()).toEqual(ATHLETE_NOT_FOUND);
    const bad = await getFolder('abc', callers.admin);
    expect(bad.statusCode).toBe(400);
    expect(bad.json<{ error: { code: string } }>().error.code).toBe('validation_failed');
  });
});

// Upload

describe('POST /athletes/:id/documents', () => {
  it('creates version 1 then version 2, each pending and stored as a checked athlete_document', async () => {
    const { athlete, callers } = await family();

    const first = await upload(athlete.id, callers.guardian, [
      typePart(types.identity.id),
      filePart(fixtures.pdf(), 'rg.pdf'),
    ]);
    const second = await upload(athlete.id, callers.self, [
      typePart(types.identity.id),
      { name: 'file', filename: 'rg-novo.png', content: fixtures.png(), contentType: 'image/png' },
    ]);

    expect(first.statusCode).toBe(201);
    expect(first.json()).toEqual({
      id: expect.any(String) as string,
      documentTypeId: types.identity.id,
      version: 1,
      status: 'pending',
      expiresAt: null,
      originalName: 'rg.pdf',
      mimeType: 'application/pdf',
      sizeBytes: fixtures.pdf().length,
      uploadedAt: expect.any(String) as string,
      fromEnrollment: false,
      reviewedAt: null,
      reviewNote: null,
    });
    expect(second.statusCode).toBe(201);
    expect(second.json()).toMatchObject({ version: 2, status: 'pending', mimeType: 'image/png' });

    const row = await documentRow(first.json<DocumentVersionBody>().id);
    expect(row).toMatchObject({
      athleteId: athlete.id,
      uploadedBy: callers.guardian.userId,
      enrollmentId: null,
    });
    const [file] = await db().select().from(files).where(eq(files.id, row.fileId));
    expect(file).toMatchObject({
      kind: 'athlete_document',
      mimeType: 'application/pdf',
      uploadedBy: callers.guardian.userId,
      isPublic: false,
    });
  });

  it.each(['jpeg', 'png', 'webp'] as const)(
    'keeps a photographed document (%s) byte for byte, metadata included: it is evidence',
    async (format) => {
      const { athlete, callers } = await family();
      const photo = await leakyPhoto(format);

      const created = await uploadDocument(
        athlete.id,
        callers.guardian,
        types.identity.id,
        photo.bytes,
      );

      const { fileId } = await documentRow(created.id);
      const [file] = await db().select().from(files).where(eq(files.id, fileId));
      const bytes = await readFile(join(storageDir, file!.storageKey));
      expect(bytes.equals(photo.bytes)).toBe(true);
      expect(file).toMatchObject({
        sizeBytes: photo.bytes.length,
        sha256: createHash('sha256').update(photo.bytes).digest('hex'),
      });
    },
  );

  it('accepts the file part before the type part', async () => {
    const { athlete, callers } = await family();
    const response = await upload(athlete.id, callers.management, [
      filePart(fixtures.pdf()),
      typePart(types.medical.id),
    ]);
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ documentTypeId: types.medical.id, version: 1 });
  });

  it('numbers versions per type', async () => {
    const { athlete, callers } = await family();
    await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    const medical = await uploadDocument(athlete.id, callers.guardian, types.medical.id);
    expect(medical.version).toBe(1);
  });

  it('audits document.upload on the athlete_document entity', async () => {
    const { athlete, callers } = await family();
    const uploaded = await uploadDocument(athlete.id, callers.self, types.identity.id);

    const entries = await auditsOf(uploaded.id);

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: 'document.upload',
      actorUserId: callers.self.userId,
      ip: '10.129.0.1',
    });
    expect(entries[0]!.changes).toEqual({
      athleteId: { before: null, after: athlete.id },
      documentTypeId: { before: null, after: types.identity.id },
      fileId: { before: null, after: (await documentRow(uploaded.id)).fileId },
      version: { before: null, after: 1 },
    });
  });

  it.each(FAMILY_AND_STAFF)('lets %s upload', async (role) => {
    const { athlete, callers } = await family();
    const response = await upload(athlete.id, callers[role], [
      typePart(types.identity.id),
      filePart(fixtures.pdf()),
    ]);
    expect(response.statusCode).toBe(201);
  });

  it.each(OUTSIDERS)('answers 404 to %s and stores nothing', async (role) => {
    const { athlete, callers } = await family();
    const before = await documentsState();

    const response = await upload(athlete.id, callers[role], [
      typePart(types.identity.id),
      filePart(fixtures.pdf()),
    ]);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual(ATHLETE_NOT_FOUND);
    expect(await documentsState()).toEqual(before);
  });

  it('answers 401 without a session and stores nothing', async () => {
    const { athlete } = await family();
    const before = await documentsState();
    const response = await upload(athlete.id, null, [
      typePart(types.identity.id),
      filePart(fixtures.pdf()),
    ]);
    expect(response.statusCode).toBe(401);
    expect(await documentsState()).toEqual(before);
  });

  it.each([
    ['an HTML page renamed .pdf', fixtures.html(), 'file_type_not_allowed'],
    ['bytes of no known type', fixtures.random(2048), 'file_type_not_allowed'],
    ['a PDF of 10 MB + 1 byte', fixtures.pdf(10 * MB), 'file_too_large'],
  ])('refuses %s with 400 and stores nothing', async (_case, content, code) => {
    const { athlete, callers } = await family();
    const before = await documentsState();

    const response = await upload(athlete.id, callers.guardian, [
      typePart(types.identity.id),
      filePart(content),
    ]);

    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { code: string } }>().error.code).toBe(code);
    expect(await documentsState()).toEqual(before);
  });

  it('refuses an inactive, unknown or malformed type, and a minors-only type for an adult', async () => {
    const { athlete, callers } = await family(ADULT_BIRTH_DATE);
    const before = await documentsState();

    // One at a time: four at once would pass the upload cap (429).
    const responses = [];
    for (const id of [types.inactive.id, MISSING_ID, 'abc', types.guardian.id]) {
      responses.push(
        await upload(athlete.id, callers.management, [typePart(id), filePart(fixtures.pdf())]),
      );
    }

    for (const response of responses) {
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        error: {
          code: 'invalid_document_type',
          message: 'Tipo de documento inválido. Escolha um da lista.',
        },
      });
    }
    expect(await documentsState()).toEqual(before);
  });

  it('refuses a body without exactly one type and one file', async () => {
    const { athlete, callers } = await family();
    const before = await documentsState();

    const noFile = await upload(athlete.id, callers.management, [typePart(types.identity.id)]);
    const noType = await upload(athlete.id, callers.management, [filePart(fixtures.pdf())]);
    const twoFiles = await upload(athlete.id, callers.management, [
      typePart(types.identity.id),
      filePart(fixtures.pdf()),
      filePart(fixtures.pdf(), 'outro.pdf'),
    ]);
    const otherName = await upload(athlete.id, callers.management, [
      typePart(types.identity.id),
      { name: 'photo', filename: 'x.pdf', content: fixtures.pdf() },
    ]);
    const json = await call('POST', `/api/athletes/${athlete.id}/documents`, callers.management, {
      documentTypeId: types.identity.id,
    });

    for (const response of [noFile, noType, twoFiles, otherName, json]) {
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        error: {
          code: 'invalid_document',
          message: 'Escolha o tipo de documento e envie um arquivo.',
        },
      });
    }
    expect(await documentsState()).toEqual(before);
  });

  it('gives two concurrent uploads of the same type distinct versions, never a 500', async () => {
    const { athlete, callers } = await family();

    const responses = await Promise.all([
      upload(athlete.id, callers.guardian, [typePart(types.identity.id), filePart(fixtures.pdf())]),
      upload(athlete.id, callers.self, [typePart(types.identity.id), filePart(fixtures.pdf())]),
    ]);

    expect(responses.map((response) => response.statusCode)).toEqual([201, 201]);
    const versions = responses.map((response) => response.json<DocumentVersionBody>().version);
    expect(versions.sort()).toEqual([1, 2]);
  });
});

/** The global cap on documents read at the same time (see MAX_CONCURRENT_DOCUMENT_UPLOADS). */
const UPLOAD_CAPACITY = 3;

/**
 * A document upload whose body stops in the middle of its file until the test releases it, as a
 * slow phone upload would. `reading` resolves when the API starts reading the body, which it only
 * does after the permission check and a free slot; it rejects if the API answers before reading.
 */
function stalledUpload(athleteId: string, who: Caller, content = fixtures.pdf()) {
  const { payload, headers } = multipartForm([
    typePart(types.identity.id),
    filePart(Buffer.concat([content, Buffer.alloc(2000, 0x20)])),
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
    method: 'POST',
    url: `/api/athletes/${athleteId}/documents`,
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
  };
}

describe('POST /athletes/:id/documents under concurrent uploads', () => {
  it(`reads at most ${UPLOAD_CAPACITY} documents at once and answers 429 to the next`, async () => {
    const { athlete, callers } = await family();
    const stalled = Array.from({ length: UPLOAD_CAPACITY }, () =>
      stalledUpload(athlete.id, callers.guardian),
    );
    await Promise.all(stalled.map((pending) => pending.reading));
    const before = await documentsState();

    const extra = await upload(athlete.id, callers.management, [
      typePart(types.identity.id),
      filePart(fixtures.pdf()),
    ]);
    expect(extra.statusCode).toBe(429);
    expect(extra.json()).toEqual({
      error: {
        code: 'rate_limited',
        message: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
      },
    });
    // The permission comes first: a caller who may not see the athlete still gets 404.
    const denied = await upload(athlete.id, callers.otherGuardian, [
      typePart(types.identity.id),
      filePart(fixtures.pdf()),
    ]);
    expect(denied.statusCode).toBe(404);
    expect(await documentsState()).toEqual(before);

    const finished = await Promise.all(stalled.map((pending) => pending.finish()));
    expect(finished.map((response) => response.statusCode)).toEqual([201, 201, 201]);
    expect(finished.map((response) => response.json<DocumentVersionBody>().version).sort()).toEqual(
      [1, 2, 3],
    );
    const after = await upload(athlete.id, callers.self, [
      typePart(types.identity.id),
      filePart(fixtures.pdf()),
    ]);
    expect(after.statusCode).toBe(201);
  });

  it('frees the slot when a stalled upload is refused', async () => {
    const { athlete, callers } = await family();
    const refused = stalledUpload(athlete.id, callers.self, fixtures.html());
    const kept = [stalledUpload(athlete.id, callers.self), stalledUpload(athlete.id, callers.self)];
    await Promise.all([refused.reading, ...kept.map((pending) => pending.reading)]);

    expect((await refused.finish()).statusCode).toBe(400);
    const next = await upload(athlete.id, callers.admin, [
      typePart(types.identity.id),
      filePart(fixtures.pdf()),
    ]);
    expect(next.statusCode).toBe(201);
    const finished = await Promise.all(kept.map((pending) => pending.finish()));
    expect(finished.map((response) => response.statusCode)).toEqual([201, 201]);
  });
});

// Download

describe('GET /documents/:id/file', () => {
  it.each(FAMILY_AND_STAFF)('streams the file to %s with the file headers', async (role) => {
    const { athlete, callers } = await family();
    const uploaded = await uploadDocument(athlete.id, callers.guardian, types.identity.id);

    const response = await getFile(uploaded.id, callers[role]);

    expect(response.statusCode).toBe(200);
    expect(response.rawPayload.equals(fixtures.pdf())).toBe(true);
    expect(response.headers['content-type']).toBe('application/pdf');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers['content-disposition']).toMatch(/^inline/);
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
  });

  it.each(OUTSIDERS)('answers 404 to %s, as for a document that does not exist', async (role) => {
    const { athlete, callers } = await family();
    const uploaded = await uploadDocument(athlete.id, callers.guardian, types.identity.id);

    const response = await getFile(uploaded.id, callers[role]);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual(DOCUMENT_NOT_FOUND);
  });

  it('answers 404 to the guardian of one athlete for a document of another', async () => {
    const mine = await family();
    const theirs = await family();
    const uploaded = await uploadDocument(theirs.athlete.id, theirs.callers.self, types.medical.id);

    const response = await getFile(uploaded.id, mine.callers.guardian);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual(DOCUMENT_NOT_FOUND);
  });

  it('answers 401 without a session, 404 for an unknown id and 400 for a bad id', async () => {
    const { athlete, callers } = await family();
    const uploaded = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    expect((await getFile(uploaded.id, null)).statusCode).toBe(401);
    expect((await getFile(MISSING_ID, callers.admin)).json()).toEqual(DOCUMENT_NOT_FOUND);
    expect((await getFile('abc', callers.admin)).statusCode).toBe(400);
  });
});

// Review queue

interface QueueBody {
  documents: (DocumentVersionBody & {
    athlete: { id: string; fullName: string; registrationNumber: number };
    documentType: { id: string; name: string };
  })[];
  page: number;
  pageSize: number;
  total: number;
}

/** Every page of the queue, as management sees it. */
async function wholeQueue(who: Caller): Promise<QueueBody['documents']> {
  const all: QueueBody['documents'] = [];
  for (let page = 1; ; page++) {
    const body = (await getQueue(who, `?page=${page}&pageSize=100`)).json<QueueBody>();
    all.push(...body.documents);
    if (all.length >= body.total || body.documents.length === 0) return all;
  }
}

describe('GET /documents/review-queue', () => {
  it('lists the pending latest versions, oldest first, with the athlete and the type', async () => {
    const { athlete, callers } = await family();
    const first = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    const medical = await uploadDocument(athlete.id, callers.guardian, types.medical.id);
    const replaced = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    const approved = await uploadDocument(athlete.id, callers.guardian, types.guardian.id);
    await approve(approved.id, callers.management);

    const queue = await wholeQueue(callers.management);

    const ids = queue.map((item) => item.id);
    expect(ids).not.toContain(first.id);
    expect(ids).not.toContain(approved.id);
    expect(ids.indexOf(medical.id)).toBeLessThan(ids.indexOf(replaced.id));
    const uploadedAts = queue.map((item) => item.uploadedAt);
    expect(uploadedAts).toEqual([...uploadedAts].sort());
    expect(queue.find((item) => item.id === medical.id)).toMatchObject({
      version: 1,
      status: 'pending',
      athlete: { id: athlete.id, fullName: 'Atleta da Pasta' },
      documentType: { id: types.medical.id, name: 'Atestado médico' },
    });
  });

  it('pages through the queue', async () => {
    const { athlete, callers } = await family();
    await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    await uploadDocument(athlete.id, callers.guardian, types.medical.id);

    const page1 = (await getQueue(callers.admin, '?page=1&pageSize=1')).json<QueueBody>();
    const page2 = (await getQueue(callers.admin, '?page=2&pageSize=1')).json<QueueBody>();

    expect(page1).toMatchObject({ page: 1, pageSize: 1 });
    expect(page1.documents).toHaveLength(1);
    expect(page2.documents).toHaveLength(1);
    expect(page2.documents[0]!.id).not.toBe(page1.documents[0]!.id);
    expect(page1.total).toBeGreaterThanOrEqual(2);
    const [pendingLatest] = await db().execute<{ total: number }>(sql`
      select count(*)::int as total from ${athleteDocuments} d
      where d.status = 'pending' and d.version = (
        select max(v.version) from ${athleteDocuments} v
        where v.athlete_id = d.athlete_id and v.document_type_id = d.document_type_id
      )`);
    expect(page1.total).toBe(pendingLatest!.total);
  });

  it.each(NOT_REVIEWERS)('answers 403 to %s', async (role) => {
    const { callers } = await family();
    const response = await getQueue(callers[role]);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual(FORBIDDEN);
  });

  it('answers 401 without a session and 400 for a bad page size', async () => {
    const { callers } = await family();
    expect((await getQueue(null)).statusCode).toBe(401);
    expect((await getQueue(callers.admin, '?pageSize=101')).statusCode).toBe(400);
  });
});

// Approve

describe('POST /documents/:id/approve', () => {
  it('approves the latest version and sets the expiry from the validity', async () => {
    const { athlete, callers } = await family();
    const medical = await uploadDocument(athlete.id, callers.guardian, types.medical.id);

    const response = await approve(medical.id, callers.management);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      id: medical.id,
      status: 'approved',
      expiresAt: '2027-11-25',
      reviewNote: null,
    });
    expect(await documentRow(medical.id)).toMatchObject({
      status: 'approved',
      expiresAt: '2027-11-25',
      reviewedBy: callers.management.userId,
      reviewedAt: ENROLLMENT_TEST_NOW,
    });
  });

  it('leaves the expiry empty for a type with no validity', async () => {
    const { athlete, callers } = await family();
    const identity = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    const response = await approve(identity.id, callers.admin);
    expect(response.json()).toMatchObject({ status: 'approved', expiresAt: null });
  });

  it('counts the validity from today in Rio Verde', async () => {
    const { athlete, callers } = await family();
    const medical = await uploadDocument(athlete.id, callers.guardian, types.medical.id);

    const response = await approve(medical.id, callers.admin, lateApp);

    expect(response.json()).toMatchObject({ expiresAt: '2027-11-25' });
  });

  it('audits document.approve on the athlete_document entity', async () => {
    const { athlete, callers } = await family();
    const medical = await uploadDocument(athlete.id, callers.guardian, types.medical.id);
    await approve(medical.id, callers.management);

    const entries = await auditsOf(medical.id);

    expect(entries.map((entry) => entry.action)).toEqual(['document.upload', 'document.approve']);
    expect(entries[1]).toMatchObject({ actorUserId: callers.management.userId });
    expect(entries[1]!.changes).toEqual({
      athleteId: { before: athlete.id, after: athlete.id },
      documentTypeId: { before: types.medical.id, after: types.medical.id },
      version: { before: 1, after: 1 },
      status: { before: 'pending', after: 'approved' },
      expiresAt: { before: null, after: '2027-11-25' },
    });
  });

  it('answers 409 not_latest_version for an older version and changes nothing', async () => {
    const { athlete, callers } = await family();
    const first = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    const before = await documentsState();

    const response = await approve(first.id, callers.management);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: {
        code: 'not_latest_version',
        message: 'Só a versão mais recente do documento pode ser analisada.',
      },
    });
    expect(await documentsState()).toEqual(before);
  });

  it('answers 409 already_reviewed for a version that is not pending', async () => {
    const { athlete, callers } = await family();
    const identity = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    await approve(identity.id, callers.management);
    const before = await documentsState();

    const response = await approve(identity.id, callers.admin);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: { code: 'already_reviewed', message: 'Este documento já foi analisado.' },
    });
    expect(await documentsState()).toEqual(before);
  });

  it.each(NOT_REVIEWERS)('answers 403 to %s and changes nothing', async (role) => {
    const { athlete, callers } = await family();
    const identity = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    const before = await documentsState();

    const response = await approve(identity.id, callers[role]);

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual(FORBIDDEN);
    expect(await documentsState()).toEqual(before);
  });

  it('answers 401 without a session, 404 for an unknown document and 400 for a bad id', async () => {
    const { athlete, callers } = await family();
    const identity = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    expect((await approve(identity.id, null)).statusCode).toBe(401);
    expect((await approve(MISSING_ID, callers.admin)).json()).toEqual(DOCUMENT_NOT_FOUND);
    expect((await approve('abc', callers.admin)).statusCode).toBe(400);
  });
});

// Request a resubmission

describe('POST /documents/:id/request-resubmission', () => {
  it('marks the latest version and keeps the note for the folder', async () => {
    const { athlete, callers } = await family();
    const identity = await uploadDocument(athlete.id, callers.guardian, types.identity.id);

    const response = await requestResubmission(identity.id, callers.management, {
      note: `  ${TRACKED_NOTE}  `,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      id: identity.id,
      status: 'resubmit_requested',
      reviewNote: TRACKED_NOTE,
      expiresAt: null,
    });
    expect(await documentRow(identity.id)).toMatchObject({
      status: 'resubmit_requested',
      reviewNote: TRACKED_NOTE,
      reviewedBy: callers.management.userId,
      reviewedAt: ENROLLMENT_TEST_NOW,
    });
  });

  it('may follow an approval (an expired or wrong document) and clears the expiry', async () => {
    const { athlete, callers } = await family();
    const medical = await uploadDocument(athlete.id, callers.guardian, types.medical.id);
    await approve(medical.id, callers.management);

    const response = await requestResubmission(medical.id, callers.admin, { note: 'Vencido' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'resubmit_requested', expiresAt: null });
  });

  it('answers 409 already_reviewed when a resubmission was already requested', async () => {
    const { athlete, callers } = await family();
    const identity = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    await requestResubmission(identity.id, callers.management, { note: 'Ilegível' });
    const before = await documentsState();

    const response = await requestResubmission(identity.id, callers.management, {
      note: 'De novo',
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: {
        code: 'already_reviewed',
        message: 'O reenvio deste documento já foi solicitado.',
      },
    });
    expect(await documentsState()).toEqual(before);
  });

  it('queues one document_resubmission email per login of the athlete and the guardians', async () => {
    // createAthlete names the athlete's person 'Atleta da Pasta'.
    const self = await caller();
    const athlete = await createAthlete({ personId: self.personId });
    const active = await caller([], 'active', 'Ana Mãe');
    const invited = await caller([], 'invited', 'João Pai');
    const inactive = await caller([], 'inactive', 'Avó Inativa');
    const [noLogin] = await db()
      .insert(people)
      .values({ fullName: 'Tia Sem Login' })
      .returning({ id: people.id });
    await linkGuardian(athlete, active, true);
    await linkGuardian(athlete, invited, false);
    await linkGuardian(athlete, inactive, false);
    await linkGuardian(athlete, { personId: noLogin!.id }, false);
    const management = await caller(['management']);
    const identity = await uploadDocument(athlete.id, active, types.identity.id);

    const response = await requestResubmission(identity.id, management, { note: TRACKED_NOTE });

    expect(response.statusCode).toBe(200);
    const emails = await db()
      .select()
      .from(emailOutbox)
      .where(
        inArray(emailOutbox.toEmail, [self.email, active.email, invited.email, inactive.email]),
      )
      .orderBy(asc(emailOutbox.toEmail));
    expect(emails.map((email) => [email.toEmail, email.template, email.payload])).toEqual(
      [
        [self.email, 'Atleta da Pasta'],
        [active.email, 'Ana Mãe'],
        [invited.email, 'João Pai'],
      ]
        .sort(([a], [b]) => a!.localeCompare(b!))
        .map(([to, name]) => [
          to,
          'document_resubmission',
          {
            documentTypeName: 'Documento de identidade',
            athleteId: athlete.id,
            recipientName: name,
          },
        ]),
    );
    const outboxText = await db()
      .select({ text: sql<string>`${emailOutbox}::text` })
      .from(emailOutbox);
    expect(outboxText.map((row) => row.text).join('\n')).not.toContain(TRACKED_NOTE);
  });

  it('queues nothing when neither the athlete nor a guardian has a login', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const identity = await uploadDocument(athlete.id, management, types.identity.id);
    const [before] = await db().select({ total: count() }).from(emailOutbox);

    const response = await requestResubmission(identity.id, management, { note: 'Ilegível' });

    expect(response.statusCode).toBe(200);
    const [after] = await db().select({ total: count() }).from(emailOutbox);
    expect(after!.total).toBe(before!.total);
  });

  it('audits document.request_resubmission with the note by name only', async () => {
    const { athlete, callers } = await family();
    const identity = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    await requestResubmission(identity.id, callers.admin, { note: TRACKED_NOTE });

    const entries = await auditsOf(identity.id);

    expect(entries.map((entry) => entry.action)).toEqual([
      'document.upload',
      'document.request_resubmission',
    ]);
    expect(entries[1]!.changes).toEqual({
      athleteId: { before: athlete.id, after: athlete.id },
      documentTypeId: { before: types.identity.id, after: types.identity.id },
      version: { before: 1, after: 1 },
      status: { before: 'pending', after: 'resubmit_requested' },
      reviewNote: { redacted: true },
    });
    expect(JSON.stringify(entries)).not.toContain(TRACKED_NOTE);
  });

  it('answers 409 not_latest_version for an older version and changes nothing', async () => {
    const { athlete, callers } = await family();
    const first = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    const before = await documentsState();

    const response = await requestResubmission(first.id, callers.management, { note: 'Ilegível' });

    expect(response.statusCode).toBe(409);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('not_latest_version');
    expect(await documentsState()).toEqual(before);
  });

  it.each([
    ['no note', {}],
    ['an empty note', { note: '' }],
    ['a blank note', { note: '   ' }],
    ['a note of 501 characters', { note: 'a'.repeat(501) }],
  ])('answers 400 for %s and changes nothing', async (_case, body) => {
    const { athlete, callers } = await family();
    const identity = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    const before = await documentsState();

    const response = await requestResubmission(identity.id, callers.management, body);

    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('validation_failed');
    expect(await documentsState()).toEqual(before);
  });

  it('accepts a note of exactly 500 characters', async () => {
    const { athlete, callers } = await family();
    const identity = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    const response = await requestResubmission(identity.id, callers.management, {
      note: 'a'.repeat(500),
    });
    expect(response.statusCode).toBe(200);
  });

  it.each(NOT_REVIEWERS)('answers 403 to %s and changes nothing', async (role) => {
    const { athlete, callers } = await family();
    const identity = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    const before = await documentsState();

    const response = await requestResubmission(identity.id, callers[role], { note: 'Ilegível' });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual(FORBIDDEN);
    expect(await documentsState()).toEqual(before);
  });

  it('answers 401 without a session and 404 for an unknown document', async () => {
    const { athlete, callers } = await family();
    const identity = await uploadDocument(athlete.id, callers.guardian, types.identity.id);
    expect((await requestResubmission(identity.id, null, { note: 'x' })).statusCode).toBe(401);
    expect((await requestResubmission(MISSING_ID, callers.admin, { note: 'x' })).json()).toEqual(
      DOCUMENT_NOT_FOUND,
    );
  });
});

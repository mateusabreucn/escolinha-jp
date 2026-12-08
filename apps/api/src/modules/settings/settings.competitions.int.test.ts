import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { fixtures, multipartForm } from '../../../test/helpers/files.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { auditLogs, files, foundationSettings } from '../../db/schema/index.js';

// Configurações → Competições (M7-D31): the club's CBAt code and acronym and the default travel
// authorization template. Management and admin only, audited as `settings.update`.

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;
const COOKIE = 'jp_session';

const f = feedbackFixtures(db, () => app, 'competitions');
const { call, caller } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    now: () => new Date('2026-12-08T15:00:00Z'),
  });
});

afterEach(async () => {
  await db().delete(foundationSettings);
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

const read = (who: Caller | null) => call('GET', '/api/settings/competitions', who);
const update = (who: Caller | null, body: unknown) =>
  call('PATCH', '/api/settings/competitions', who, body);

function uploadTemplate(who: Caller | null, content: Buffer, filename = 'Termo padrão.pdf') {
  const { payload, headers } = multipartForm([
    { name: 'file', filename, content, contentType: 'application/pdf' },
  ]);
  return app.inject({
    method: 'PUT',
    url: '/api/settings/competitions/travel-template',
    headers: { ...headers, origin: TEST_APP_URL },
    payload,
    ...(who ? { cookies: { [COOKIE]: who.cookie } } : {}),
  });
}

async function storedRow() {
  const [row] = await db().select().from(foundationSettings).where(eq(foundationSettings.id, 1));
  return row;
}

async function settingsAudit(by: Caller) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'foundation_settings'), eq(auditLogs.actorUserId, by.userId)))
    .orderBy(asc(auditLogs.id));
}

describe('GET /settings/competitions', () => {
  it('answers empty values while nothing was set', async () => {
    const response = await read(await caller(['management']));
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      cbatClubCode: null,
      cbatClubAcronym: null,
      travelTemplate: null,
    });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('refuses coaches and families with 403 and anonymous callers with 401', async () => {
    for (const who of [await caller(['coach']), await f.athleteCaller(), await caller()]) {
      expect((await read(who)).statusCode).toBe(403);
    }
    expect((await read(null)).statusCode).toBe(401);
  });
});

describe('PATCH /settings/competitions', () => {
  it('stores the club code and acronym, keeps the attendance settings, audited', async () => {
    await db().insert(foundationSettings).values({ id: 1, lowAttendanceThreshold: 75 });
    const admin = await caller(['admin']);
    const response = await update(admin, { cbatClubCode: '1234', cbatClubAcronym: 'EJP' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      cbatClubCode: '1234',
      cbatClubAcronym: 'EJP',
      travelTemplate: null,
    });
    expect(await storedRow()).toMatchObject({ lowAttendanceThreshold: 75, cbatClubCode: '1234' });
    const audit = await settingsAudit(admin);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'settings.update',
      changes: {
        cbatClubCode: { before: null, after: '1234' },
        cbatClubAcronym: { before: null, after: 'EJP' },
      },
    });
  });

  it('stores an empty value as none and creates the row when missing', async () => {
    const manager = await caller(['management']);
    await update(manager, { cbatClubCode: 'ABC' });
    const response = await update(manager, { cbatClubCode: '' });
    expect(response.json()).toMatchObject({ cbatClubCode: null });
    expect((await storedRow())!.cbatClubCode).toBeNull();
  });

  it('answers 400 to values too long or unknown fields and changes nothing', async () => {
    const admin = await caller(['admin']);
    for (const body of [
      { cbatClubCode: 'x'.repeat(21) },
      { cbatClubAcronym: 'x'.repeat(16) },
      { travelAuthorizationTemplateFileId: '99999999-9999-4999-8999-999999999999' },
      {},
    ]) {
      expect((await update(admin, body)).statusCode).toBe(400);
    }
    expect(await storedRow()).toBeUndefined();
    expect(await settingsAudit(admin)).toEqual([]);
  });

  it('refuses a coach with 403 and anonymous with 401; nothing changes', async () => {
    const coach = await caller(['coach']);
    expect((await update(coach, { cbatClubCode: '1' })).statusCode).toBe(403);
    expect((await update(null, { cbatClubCode: '1' })).statusCode).toBe(401);
    expect(await storedRow()).toBeUndefined();
  });
});

describe('PUT and GET /settings/competitions/travel-template', () => {
  it('stores the default template, audited, and streams it to management', async () => {
    const manager = await caller(['management']);
    const missing = await call('GET', '/api/settings/competitions/travel-template', manager);
    expect(missing.statusCode).toBe(404);
    expect(errorOf(missing).code).toBe('template_missing');

    const content = fixtures.pdf(10);
    const response = await uploadTemplate(manager, content);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      travelTemplate: { name: 'Termo padrão.pdf', uploadedAt: expect.any(String) as string },
    });
    const fileId = (await storedRow())!.travelAuthorizationTemplateFileId!;
    const [file] = await db().select().from(files).where(eq(files.id, fileId));
    expect(file).toMatchObject({ kind: 'event_authorization_template' });
    expect((await settingsAudit(manager)).at(-1)).toMatchObject({
      action: 'settings.update',
      changes: { travelAuthorizationTemplateFileId: { before: null, after: fileId } },
    });

    const download = await call('GET', '/api/settings/competitions/travel-template', manager);
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toBe('application/pdf');
    expect(download.rawPayload.equals(content)).toBe(true);
  });

  it('refuses a file that is not a PDF with 400, a coach with 403, anonymous with 401; stores nothing', async () => {
    const manager = await caller(['management']);
    const before = await db().select({ id: files.id }).from(files);
    const png = await uploadTemplate(manager, fixtures.png());
    expect(png.statusCode).toBe(400);
    expect(errorOf(png).code).toBe('file_type_not_allowed');
    expect((await uploadTemplate(await caller(['coach']), fixtures.pdf())).statusCode).toBe(403);
    expect((await uploadTemplate(null, fixtures.pdf())).statusCode).toBe(401);
    expect(await db().select({ id: files.id }).from(files)).toHaveLength(before.length);
    expect(await storedRow()).toBeUndefined();
    const coachRead = await call(
      'GET',
      '/api/settings/competitions/travel-template',
      await caller(['coach']),
    );
    expect(coachRead.statusCode).toBe(403);
  });
});

import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { auditLogs, foundationSettings } from '../../db/schema/index.js';

// Configurações → "Frequência e avisos" (M6-D23): threshold, minimum expected days and the
// management notice email; management and admin read and edit, audited as `settings.update`.

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'settings');
const { call, caller } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    now: () => new Date('2026-12-04T15:00:00Z'),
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

interface SettingsBody {
  lowAttendanceThreshold: number;
  lowAttendanceMinDays: number;
  noticeEmail: string | null;
}

const read = (who: Caller | null) => call('GET', '/api/settings/attendance', who);
const update = (who: Caller | null, body: unknown) =>
  call('PATCH', '/api/settings/attendance', who, body);

async function storedRow() {
  const [row] = await db().select().from(foundationSettings).where(eq(foundationSettings.id, 1));
  return row;
}

/** The audit log is append-only and shared by the tests: each looks at its caller's rows. */
async function settingsAudit(by: Caller) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'foundation_settings'), eq(auditLogs.actorUserId, by.userId)))
    .orderBy(asc(auditLogs.id));
}

describe('GET /settings/attendance', () => {
  it('answers the defaults when the foundation row was never written', async () => {
    const manager = await caller(['management']);
    const response = await read(manager);
    expect(response.statusCode).toBe(200);
    expect(response.json<SettingsBody>()).toEqual({
      lowAttendanceThreshold: 60,
      lowAttendanceMinDays: 3,
      noticeEmail: null,
    });
  });

  it('answers the stored values to admin', async () => {
    await db().insert(foundationSettings).values({
      id: 1,
      name: 'Escolinha JP',
      lowAttendanceThreshold: 75,
      lowAttendanceMinDays: 4,
      noticeEmail: 'gestao@example.org',
    });
    const admin = await caller(['admin']);
    expect((await read(admin)).json<SettingsBody>()).toEqual({
      lowAttendanceThreshold: 75,
      lowAttendanceMinDays: 4,
      noticeEmail: 'gestao@example.org',
    });
  });

  it('refuses coaches and family with 403 and anonymous callers with 401', async () => {
    const coach = await caller(['coach']);
    const member = await f.athleteCaller();
    for (const who of [coach, member]) expect((await read(who)).statusCode).toBe(403);
    expect((await read(null)).statusCode).toBe(401);
  });
});

describe('PATCH /settings/attendance', () => {
  it('changes the given fields, keeps the others and the foundation data, audited', async () => {
    await db().insert(foundationSettings).values({ id: 1, name: 'Escolinha JP' });
    const manager = await caller(['management']);
    const response = await update(manager, {
      lowAttendanceThreshold: 70,
      noticeEmail: 'avisos@example.org',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<SettingsBody>()).toEqual({
      lowAttendanceThreshold: 70,
      lowAttendanceMinDays: 3,
      noticeEmail: 'avisos@example.org',
    });
    expect(await storedRow()).toMatchObject({ name: 'Escolinha JP', lowAttendanceThreshold: 70 });

    const audit = await settingsAudit(manager);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'settings.update',
      entityId: null,
      actorUserId: manager.userId,
      changes: {
        lowAttendanceThreshold: { before: 60, after: 70 },
        noticeEmail: { before: null, after: 'avisos@example.org' },
      },
    });
  });

  it('creates the foundation row when it is missing', async () => {
    const admin = await caller(['admin']);
    expect((await update(admin, { lowAttendanceMinDays: 5 })).statusCode).toBe(200);
    expect(await storedRow()).toMatchObject({
      lowAttendanceMinDays: 5,
      lowAttendanceThreshold: 60,
    });
  });

  it('stores an empty notice email as none', async () => {
    await db().insert(foundationSettings).values({ id: 1, noticeEmail: 'gestao@example.org' });
    const admin = await caller(['admin']);
    const response = await update(admin, { noticeEmail: '' });
    expect(response.json<SettingsBody>().noticeEmail).toBeNull();
    expect((await storedRow())!.noticeEmail).toBeNull();
  });

  it('writes no audit row when nothing changes', async () => {
    const admin = await caller(['admin']);
    expect((await update(admin, { lowAttendanceThreshold: 60 })).statusCode).toBe(200);
    expect(await settingsAudit(admin)).toEqual([]);
  });

  it('refuses values outside the ranges with 400 and changes nothing', async () => {
    const admin = await caller(['admin']);
    for (const body of [
      { lowAttendanceThreshold: 0 },
      { lowAttendanceThreshold: 101 },
      { lowAttendanceThreshold: 60.5 },
      { lowAttendanceMinDays: 0 },
      { lowAttendanceMinDays: 32 },
      { noticeEmail: 'não é email' },
      { noticeEmail: `${'a'.repeat(250)}@example.org` },
      { unknown: true },
      {},
    ]) {
      expect((await update(admin, body)).statusCode).toBe(400);
    }
    expect(await storedRow()).toBeUndefined();
    expect(await settingsAudit(admin)).toEqual([]);
  });

  it('refuses a coach with 403 and changes nothing', async () => {
    const coach = await caller(['coach']);
    expect((await update(coach, { lowAttendanceThreshold: 10 })).statusCode).toBe(403);
    expect((await update(null, { lowAttendanceThreshold: 10 })).statusCode).toBe(401);
    expect(await storedRow()).toBeUndefined();
    expect(await settingsAudit(coach)).toEqual([]);
  });

  it('is never stored by a cache', async () => {
    const admin = await caller(['admin']);
    expect((await read(admin)).headers['cache-control']).toBe('no-store');
  });
});

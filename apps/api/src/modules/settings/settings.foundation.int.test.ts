import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { auditLogs, foundationSettings } from '../../db/schema/index.js';

// Configurações → Fundação (DEV-309, M9-D4/D11): public name, address, phone and e-mail.
// Management and admin read and edit; CNPJ is never exposed or edited here. Changes are audited
// as `settings.update` on `foundation_settings` and trigger one site revalidation after commit.

const SECRET = 'foundation-int-revalidate-secret';

interface ReceivedCall {
  method: string | undefined;
  url: string | undefined;
  secret: string | string[] | undefined;
}

interface FoundationBody {
  name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
}

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let receiver: Server;
let receiverUrl: string;
let received: ReceivedCall[] = [];
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'foundation');
const { call, caller } = f;

async function waitForCalls(expected: number, timeoutMs = 600): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (received.length < expected) {
    if (Date.now() >= deadline) {
      throw new Error(`Expected ${expected} revalidation call(s), got ${received.length}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  await new Promise((resolve) => setTimeout(resolve, 40));
}

async function expectNoCalls(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 80));
  expect(received).toHaveLength(0);
}

beforeAll(async () => {
  receiver = createServer((req: IncomingMessage, res: ServerResponse) => {
    received.push({
      method: req.method,
      url: req.url,
      secret: req.headers['x-revalidate-secret'],
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ revalidated: true }));
  });
  await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve));
  const { port } = receiver.address() as AddressInfo;
  receiverUrl = `http://127.0.0.1:${port}/api/revalidate`;

  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url, {
      siteRevalidate: { url: receiverUrl, secret: SECRET },
    }),
    db: connection.db,
    now: () => new Date('2026-12-14T15:00:00Z'),
    siteRevalidateTimeoutMs: 150,
  });
});

afterEach(async () => {
  received = [];
  await db().delete(foundationSettings);
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  receiver.closeAllConnections();
  await new Promise<void>((resolve) => receiver.close(() => resolve()));
});

const read = (who: Caller | null) => call('GET', '/api/settings/foundation', who);
const update = (who: Caller | null, body: unknown) =>
  call('PATCH', '/api/settings/foundation', who, body);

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

describe('GET /settings/foundation', () => {
  it('answers empty values while nothing was set and sets no-store', async () => {
    const manager = await caller(['management']);
    const response = await read(manager);
    expect(response.statusCode).toBe(200);
    expect(response.json<FoundationBody>()).toEqual({
      name: null,
      address: null,
      phone: null,
      email: null,
    });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('answers the stored values to admin without exposing cnpj', async () => {
    await db().insert(foundationSettings).values({
      id: 1,
      name: 'Escolinha JP',
      cnpj: '12.345.678/0001-90',
      address: 'Av. Presidente Vargas, 1000, Rio Verde - GO',
      phone: '(64) 99273-7883',
      email: 'contato@escolinhajp.org',
    });
    const admin = await caller(['admin']);
    const response = await read(admin);
    expect(response.statusCode).toBe(200);
    const body = response.json<Record<string, unknown>>();
    expect(body).toEqual({
      name: 'Escolinha JP',
      address: 'Av. Presidente Vargas, 1000, Rio Verde - GO',
      phone: '(64) 99273-7883',
      email: 'contato@escolinhajp.org',
    });
    expect(body).not.toHaveProperty('cnpj');
  });

  it('refuses coach, athlete and guardian with 403 and anonymous with 401', async () => {
    const coach = await caller(['coach']);
    const athlete = await f.athleteCaller();
    const guardian = await f.guardianOf(athlete.athleteId);
    for (const who of [coach, athlete, guardian]) {
      expect((await read(who)).statusCode).toBe(403);
    }
    expect((await read(null)).statusCode).toBe(401);
  });
});

describe('PATCH /settings/foundation', () => {
  it('updates foundation data, preserves other settings and cnpj, audits, revalidates and updates GET /public/site', async () => {
    await db().insert(foundationSettings).values({
      id: 1,
      name: 'Escolinha JP',
      cnpj: '12.345.678/0001-90',
      lowAttendanceThreshold: 75,
    });
    const manager = await caller(['management']);
    const response = await update(manager, {
      name: '  Instituto Escolinha JP  ',
      address: '  Rua das Flores, 250, Rio Verde - GO  ',
      phone: ' (64) 99273-7883 ',
      email: '  Contato@EscolinhaJP.org  ',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<Record<string, unknown>>();
    expect(body).toEqual({
      name: 'Instituto Escolinha JP',
      address: 'Rua das Flores, 250, Rio Verde - GO',
      phone: '(64) 99273-7883',
      email: 'contato@escolinhajp.org',
    });
    expect(body).not.toHaveProperty('cnpj');

    expect(await storedRow()).toMatchObject({
      name: 'Instituto Escolinha JP',
      cnpj: '12.345.678/0001-90',
      address: 'Rua das Flores, 250, Rio Verde - GO',
      phone: '(64) 99273-7883',
      email: 'contato@escolinhajp.org',
      lowAttendanceThreshold: 75,
    });

    const audit = await settingsAudit(manager);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'settings.update',
      entity: 'foundation_settings',
      entityId: null,
      actorUserId: manager.userId,
      changes: {
        name: { before: 'Escolinha JP', after: 'Instituto Escolinha JP' },
        address: { before: null, after: 'Rua das Flores, 250, Rio Verde - GO' },
        phone: { before: null, after: '(64) 99273-7883' },
        email: { before: null, after: 'contato@escolinhajp.org' },
      },
    });

    await waitForCalls(1);
    expect(received).toEqual([{ method: 'POST', url: '/api/revalidate', secret: SECRET }]);

    const publicRes = await app.inject({ method: 'GET', url: '/api/public/site' });
    expect(publicRes.statusCode).toBe(200);
    const publicFoundation = publicRes.json<{ foundation: Record<string, unknown> }>().foundation;
    expect(publicFoundation).toMatchObject({
      name: 'Instituto Escolinha JP',
      address: 'Rua das Flores, 250, Rio Verde - GO',
      phone: '(64) 99273-7883',
      email: 'contato@escolinhajp.org',
    });
    expect(publicFoundation).not.toHaveProperty('cnpj');
  });

  it('creates the foundation row when it is missing', async () => {
    const admin = await caller(['admin']);
    const response = await update(admin, { name: 'Escolinha JP', phone: '6436211234' });
    expect(response.statusCode).toBe(200);
    expect(response.json<FoundationBody>()).toEqual({
      name: 'Escolinha JP',
      address: null,
      phone: '6436211234',
      email: null,
    });
    expect(await storedRow()).toMatchObject({ name: 'Escolinha JP', phone: '6436211234' });
    await waitForCalls(1);
  });

  it('clears address, phone and email with empty string, spaces or null', async () => {
    await db().insert(foundationSettings).values({
      id: 1,
      name: 'Escolinha JP',
      address: 'Rua A, 10',
      phone: '(64) 99273-7883',
      email: 'contato@escolinhajp.org',
    });
    const admin = await caller(['admin']);
    const response = await update(admin, {
      address: '',
      phone: '   ',
      email: null,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<FoundationBody>()).toEqual({
      name: 'Escolinha JP',
      address: null,
      phone: null,
      email: null,
    });
    expect(await storedRow()).toMatchObject({
      name: 'Escolinha JP',
      address: null,
      phone: null,
      email: null,
    });
    await waitForCalls(1);

    const publicRes = await app.inject({ method: 'GET', url: '/api/public/site' });
    expect(publicRes.json<{ foundation: FoundationBody }>().foundation).toMatchObject({
      name: 'Escolinha JP',
      address: null,
      phone: null,
      email: null,
    });
  });

  it('does nothing, writes no audit and sends no revalidation on an empty or unchanged patch', async () => {
    await db().insert(foundationSettings).values({
      id: 1,
      name: 'Escolinha JP',
      phone: '(64) 99273-7883',
    });
    const admin = await caller(['admin']);

    const empty = await update(admin, {});
    expect(empty.statusCode).toBe(200);
    expect(empty.json<FoundationBody>()).toEqual({
      name: 'Escolinha JP',
      address: null,
      phone: '(64) 99273-7883',
      email: null,
    });

    const same = await update(admin, { name: 'Escolinha JP', phone: '(64) 99273-7883' });
    expect(same.statusCode).toBe(200);
    expect(await settingsAudit(admin)).toEqual([]);
    await expectNoCalls();
  });

  it('refuses invalid input and unknown fields (including cnpj) with 400 and changes nothing', async () => {
    const admin = await caller(['admin']);
    for (const body of [
      { name: '' },
      { name: '   ' },
      { name: null },
      { name: 'a'.repeat(121) },
      { address: 'a'.repeat(301) },
      { phone: '123456789' },
      { phone: '123456789012' },
      { phone: '(64) 99273-788a' },
      { phone: `${' '.repeat(20)}64992737883` },
      { email: 'nao-e-email' },
      { email: `${'a'.repeat(110)}@example.org` },
      { cnpj: '12.345.678/0001-90' },
      { unknown: true },
    ]) {
      expect((await update(admin, body)).statusCode).toBe(400);
    }
    expect(await storedRow()).toBeUndefined();
    expect(await settingsAudit(admin)).toEqual([]);
    await expectNoCalls();
  });

  it('refuses coach, athlete and guardian with 403 and anonymous with 401; changes nothing', async () => {
    const coach = await caller(['coach']);
    const athlete = await f.athleteCaller();
    const guardian = await f.guardianOf(athlete.athleteId);
    for (const who of [coach, athlete, guardian]) {
      expect((await update(who, { name: 'Outro Nome' })).statusCode).toBe(403);
    }
    expect((await update(null, { name: 'Outro Nome' })).statusCode).toBe(401);
    expect(await storedRow()).toBeUndefined();
    expect(await settingsAudit(coach)).toEqual([]);
    await expectNoCalls();
  });
});

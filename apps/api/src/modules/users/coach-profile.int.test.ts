import type { StoredRole } from '@escolinha/shared';
import { count, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { coaches, users } from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';

const COOKIE = 'jp_session';
const PASSWORD = 'Senha-Senha-1';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let adminCookie: string;
let counter = 0;

const db = () => connection.db;
const nextEmail = () => `pessoa-coach-${counter++}@example.org`;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    email: { worker: false },
  });
  const admin = await createTestUser(db(), {
    email: nextEmail(),
    password: PASSWORD,
    roles: ['admin'],
  });
  adminCookie = (await createSession(db(), admin.id, { ip: null, userAgent: null })).token;
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

function call(method: 'POST' | 'PUT', url: string, payload: Record<string, unknown>) {
  return app.inject({
    method,
    url,
    headers: { origin: TEST_APP_URL, cookie: `${COOKIE}=${adminCookie}` },
    payload,
  });
}

const setRoles = (userId: string, roles: StoredRole[]) =>
  call('PUT', `/api/users/${userId}/roles`, { roles });

async function coachRows(userId: string): Promise<number> {
  const [row] = await db().select({ n: count() }).from(coaches).where(eq(coaches.userId, userId));
  return row?.n ?? 0;
}

/** A user with no roles and no coaches row, as before M5. */
async function plainUser(): Promise<string> {
  return (await createTestUser(db(), { email: nextEmail(), password: PASSWORD })).id;
}

describe('coaches row on every coach grant (M5-D4, D21)', () => {
  it('creates one coaches row when a user is invited with the coach role', async () => {
    const response = await call('POST', '/api/users', {
      fullName: 'Nova Treinadora',
      email: nextEmail(),
      roles: ['management', 'coach'],
    });

    expect(response.statusCode).toBe(201);
    expect(await coachRows(response.json<{ id: string }>().id)).toBe(1);
  });

  it('creates no coaches row when the invite has no coach role', async () => {
    const response = await call('POST', '/api/users', {
      fullName: 'Só Gestão',
      email: nextEmail(),
      roles: ['management'],
    });

    expect(response.statusCode).toBe(201);
    expect(await coachRows(response.json<{ id: string }>().id)).toBe(0);
  });

  it('creates one coaches row when the coach role is granted by replacing roles', async () => {
    const userId = await plainUser();

    const response = await setRoles(userId, ['coach']);

    expect(response.statusCode).toBe(200);
    expect(await coachRows(userId)).toBe(1);
  });

  it('keeps one row when the same roles are sent again', async () => {
    const userId = await plainUser();
    await setRoles(userId, ['coach']);

    const again = await setRoles(userId, ['coach', 'management']);

    expect(again.statusCode).toBe(200);
    expect(await coachRows(userId)).toBe(1);
  });

  it('keeps the row on revoke and reuses it when the role is granted again', async () => {
    const userId = await plainUser();
    await setRoles(userId, ['coach']);
    const [before] = await db().select().from(coaches).where(eq(coaches.userId, userId));

    expect((await setRoles(userId, [])).statusCode).toBe(200);
    expect(await coachRows(userId)).toBe(1);
    expect((await setRoles(userId, ['coach'])).statusCode).toBe(200);

    const after = await db().select().from(coaches).where(eq(coaches.userId, userId));
    expect(after).toEqual([before]);
  });

  it('creates no row when the grant is refused', async () => {
    const coach = await createTestUser(db(), {
      email: nextEmail(),
      password: PASSWORD,
      roles: ['management'],
    });
    const cookie = (await createSession(db(), coach.id, { ip: null, userAgent: null })).token;
    const userId = await plainUser();

    const response = await app.inject({
      method: 'PUT',
      url: `/api/users/${userId}/roles`,
      headers: { origin: TEST_APP_URL, cookie: `${COOKIE}=${cookie}` },
      payload: { roles: ['coach'] },
    });

    expect(response.statusCode).toBe(403);
    expect(await coachRows(userId)).toBe(0);
    const [user] = await db().select({ id: users.id }).from(users).where(eq(users.id, userId));
    expect(user).toBeDefined();
  });
});

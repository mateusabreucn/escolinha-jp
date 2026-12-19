import { Writable } from 'node:stream';
import type { StoredRole } from '@escolinha/shared';
import { count, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser, type TestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { auditLogs, users } from '../../db/schema/index.js';
import { PASSWORD_EXPIRED_ALLOWED_ROUTES } from './auth.plugin.js';
import { createSession } from './auth.service.js';
import { createUserToken } from './user-tokens.service.js';

// DEV-339: a user whose password has expired can log in, but can do nothing except change the
// password, read who they are, see or end their own sessions and log out.

const COOKIE = 'jp_session';
/** The app clock of `app`: password expiry is measured against it. */
const FIXED_NOW = new Date('2026-12-19T15:00:00.000Z');
const EXPIRED_AT = new Date('2026-12-19T14:59:59.000Z');
const VALID_UNTIL = new Date('2026-12-20T15:00:00.000Z');
const PASSWORD = 'Senha-atual-1';
const NEW_PASSWORD = 'Senha-nova-2';
const PLACEHOLDER_ID = '00000000-0000-4000-8000-000000000000';

const PASSWORD_EXPIRED = {
  error: {
    code: 'password_expired',
    message: 'Sua senha expirou. Troque a senha para continuar.',
  },
};

/**
 * Routes that take no session, so the guard never applies to them. A new route must either use
 * `requireSession` (and is then blocked while the password is expired) or be added here on purpose.
 */
const SESSION_FREE_ROUTES = new Set([
  'GET /api/health',
  'POST /api/auth/login',
  'POST /api/auth/invite/accept',
  'POST /api/auth/password/forgot',
  'POST /api/auth/password/reset',
  // Authenticated by its own feed token in the URL, never by the session cookie.
  'GET /api/calendar/feed.ics',
]);
const PUBLIC_PREFIX = '/api/public/';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;

let ipCounter = 0;
const nextIp = () => `10.9.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
let emailCounter = 0;
const nextEmail = () => `expirada-${emailCounter++}@example.org`;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    email: { worker: false },
    now: () => FIXED_NOW,
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

/** An active user whose password expires at `expiresAt` (null: no date stored). */
async function userExpiringAt(
  expiresAt: Date | null,
  roles: StoredRole[] = ['admin'],
): Promise<TestUser> {
  const user = await createTestUser(connection.db, {
    email: nextEmail(),
    password: PASSWORD,
    fullName: 'Ana Souza',
    roles,
  });
  await connection.db
    .update(users)
    .set({ passwordExpiresAt: expiresAt })
    .where(eq(users.id, user.id));
  return user;
}

async function sessionTokenFor(userId: string): Promise<string> {
  return (await createSession(connection.db, userId, { ip: null, userAgent: null })).token;
}

function call(
  method: string,
  url: string,
  token: string | null,
  payload?: Record<string, unknown>,
  target: FastifyInstance = app,
) {
  return target.inject({
    method: method as 'GET',
    url,
    remoteAddress: nextIp(),
    headers: {
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
      ...(token === null ? {} : { cookie: `${COOKIE}=${token}` }),
    },
    ...(payload === undefined ? {} : { payload }),
  });
}

const login = (email: string, password: string) =>
  call('POST', '/api/auth/login', null, { email, password });

const sessionCookieOf = (response: { cookies: { name: string; value: string }[] }) =>
  response.cookies.find((cookie) => cookie.name === COOKIE)?.value ?? null;

async function auditCount(): Promise<number> {
  const [row] = await connection.db.select({ n: count() }).from(auditLogs);
  return row?.n ?? 0;
}

describe('passwordExpired on login and GET /api/auth/me', () => {
  it.each([
    { label: 'an expiry date in the past', expiresAt: EXPIRED_AT, expected: true },
    { label: 'an expiry date equal to now', expiresAt: FIXED_NOW, expected: true },
    { label: 'an expiry date in the future', expiresAt: VALID_UNTIL, expected: false },
    { label: 'no expiry date stored', expiresAt: null, expected: false },
  ])('with $label answers passwordExpired $expected', async ({ expiresAt, expected }) => {
    const user = await userExpiringAt(expiresAt);

    const loggedIn = await login(user.email, PASSWORD);
    expect(loggedIn.statusCode).toBe(200);
    expect(loggedIn.json()).toMatchObject({ id: user.id, passwordExpired: expected });

    const me = await call('GET', '/api/auth/me', sessionCookieOf(loggedIn));
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ id: user.id, passwordExpired: expected });
  });

  it('answers a wrong password on an expired account exactly like on any account', async () => {
    const expired = await userExpiringAt(EXPIRED_AT);
    const valid = await userExpiringAt(VALID_UNTIL);

    const onExpired = await login(expired.email, 'Senha-errada-9');
    const onValid = await login(valid.email, 'Senha-errada-9');
    const onUnknown = await login('ninguem@example.org', 'Senha-errada-9');

    expect(onExpired.statusCode).toBe(401);
    expect(onExpired.json()).toEqual(onValid.json());
    expect(onExpired.json()).toEqual(onUnknown.json());
    expect(JSON.stringify(onExpired.json())).not.toMatch(/expir/i);
    expect(sessionCookieOf(onExpired)).toBeNull();
  });

  it('answers a throttled login on an expired account without the flag', async () => {
    const expired = await userExpiringAt(EXPIRED_AT);
    const ip = nextIp();
    const attempt = (password: string) =>
      app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: ip,
        headers: { origin: TEST_APP_URL },
        payload: { email: expired.email, password },
      });
    for (let i = 0; i < 5; i += 1) await attempt('Senha-errada-9');

    // Blocked pair: even the right password answers 429, with nothing about the expiry.
    const throttled = await attempt(PASSWORD);

    expect(throttled.statusCode).toBe(429);
    expect(JSON.stringify(throttled.json())).not.toMatch(/expir/i);
    expect(sessionCookieOf(throttled)).toBeNull();
  });
});

describe('routes blocked while the password is expired', () => {
  it.each([
    ['athletes', 'GET', '/api/athletes'],
    ['users', 'GET', '/api/users'],
    ['enrollments', 'GET', '/api/enrollments'],
    ['files', 'GET', `/api/documents/${PLACEHOLDER_ID}/file`],
    ['events', 'GET', '/api/events'],
    ['events (a write)', 'POST', '/api/events'],
  ])('%s: %s %s answers 403 password_expired', async (_module, method, url) => {
    const user = await userExpiringAt(EXPIRED_AT);
    const token = await sessionTokenFor(user.id);

    const response = await call(method, url, token, method === 'GET' ? undefined : {});

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual(PASSWORD_EXPIRED);
  });

  it('lets the same routes through for a user whose password has not expired', async () => {
    const user = await userExpiringAt(VALID_UNTIL);
    const token = await sessionTokenFor(user.id);

    for (const url of [
      '/api/athletes',
      '/api/users',
      '/api/enrollments',
      '/api/events?month=2026-12',
    ]) {
      expect((await call('GET', url, token)).statusCode).toBe(200);
    }
  });

  it('still answers 401 without a session, not password_expired', async () => {
    const response = await call('GET', '/api/athletes', null);

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: 'unauthorized' } });
  });

  it('writes no audit entry and logs nothing about the password for blocked requests', async () => {
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    const loggedApp = await buildApp({
      config: testConfig(database.url, { logLevel: 'debug' }),
      db: connection.db,
      email: { worker: false },
      logStream,
      now: () => FIXED_NOW,
    });
    try {
      const user = await userExpiringAt(EXPIRED_AT);
      const [row] = await connection.db
        .select({ hash: users.passwordHash })
        .from(users)
        .where(eq(users.id, user.id));
      const token = await sessionTokenFor(user.id);
      const before = await auditCount();

      for (let i = 0; i < 3; i += 1) {
        const response = await call('GET', '/api/athletes', token, undefined, loggedApp);
        expect(response.statusCode).toBe(403);
      }

      expect(await auditCount()).toBe(before);
      const log = lines.join('');
      // The requests were logged, so the checks below look at real output.
      expect(log).toContain('/api/athletes');
      for (const secret of [PASSWORD, row?.hash ?? 'missing hash', token]) {
        expect(log).not.toContain(secret);
      }
      expect(log).not.toMatch(/password_expired|passwordExpire/);
    } finally {
      await loggedApp.close();
    }
  });
});

describe('routes allowed while the password is expired', () => {
  it('GET /api/auth/me answers 200', async () => {
    const user = await userExpiringAt(EXPIRED_AT);
    const response = await call('GET', '/api/auth/me', await sessionTokenFor(user.id));
    expect(response.statusCode).toBe(200);
  });

  it('GET /api/auth/sessions answers 200', async () => {
    const user = await userExpiringAt(EXPIRED_AT);
    const response = await call('GET', '/api/auth/sessions', await sessionTokenFor(user.id));
    expect(response.statusCode).toBe(200);
  });

  it('DELETE /api/auth/sessions/:id ends another own session', async () => {
    const user = await userExpiringAt(EXPIRED_AT);
    const other = await createSession(connection.db, user.id, { ip: null, userAgent: null });
    const response = await call(
      'DELETE',
      `/api/auth/sessions/${other.sessionId}`,
      await sessionTokenFor(user.id),
    );
    expect(response.statusCode).toBe(204);
  });

  it('DELETE /api/auth/sessions answers 204', async () => {
    const user = await userExpiringAt(EXPIRED_AT);
    const response = await call('DELETE', '/api/auth/sessions', await sessionTokenFor(user.id));
    expect(response.statusCode).toBe(204);
  });

  it('POST /api/auth/logout answers 204', async () => {
    const user = await userExpiringAt(EXPIRED_AT);
    const response = await call('POST', '/api/auth/logout', await sessionTokenFor(user.id));
    expect(response.statusCode).toBe(204);
  });

  it('POST /api/auth/password/change works and the same session is unblocked at once', async () => {
    const user = await userExpiringAt(EXPIRED_AT);
    const token = await sessionTokenFor(user.id);
    expect((await call('GET', '/api/athletes', token)).statusCode).toBe(403);

    const changed = await call('POST', '/api/auth/password/change', token, {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
    });

    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toEqual({ passwordExpiresAt: '2027-12-19T15:00:00.000Z' });
    expect((await call('GET', '/api/athletes', token)).statusCode).toBe(200);
    const me = await call('GET', '/api/auth/me', token);
    expect(me.json()).toMatchObject({ passwordExpired: false });
  });

  it('POST /api/auth/password/change keeps the reuse rule: the expired password is refused', async () => {
    const user = await userExpiringAt(EXPIRED_AT);
    const token = await sessionTokenFor(user.id);
    // The current password is remembered once it has been changed away from and back.
    await call('POST', '/api/auth/password/change', token, {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    await connection.db
      .update(users)
      .set({ passwordExpiresAt: EXPIRED_AT })
      .where(eq(users.id, user.id));

    const reused = await call('POST', '/api/auth/password/change', token, {
      currentPassword: NEW_PASSWORD,
      newPassword: NEW_PASSWORD,
    });

    expect(reused.statusCode).toBe(422);
    expect((await call('GET', '/api/athletes', token)).statusCode).toBe(403);
  });
});

describe('password reset by e-mail link clears the expiry', () => {
  it('lets the user log in normally afterwards', async () => {
    const user = await userExpiringAt(EXPIRED_AT);
    const resetToken = await connection.db.transaction((tx) =>
      createUserToken(tx, user.id, 'password_reset'),
    );

    const reset = await call('POST', '/api/auth/password/reset', null, {
      token: resetToken,
      password: NEW_PASSWORD,
    });
    expect(reset.statusCode).toBe(204);

    const loggedIn = await login(user.email, NEW_PASSWORD);
    expect(loggedIn.statusCode).toBe(200);
    expect(loggedIn.json()).toMatchObject({ passwordExpired: false });
    expect((await call('GET', '/api/athletes', sessionCookieOf(loggedIn))).statusCode).toBe(200);
  });

  it('works from a browser still holding the expired session', async () => {
    const user = await userExpiringAt(EXPIRED_AT);
    const token = await sessionTokenFor(user.id);
    const resetToken = await connection.db.transaction((tx) =>
      createUserToken(tx, user.id, 'password_reset'),
    );

    const reset = await call('POST', '/api/auth/password/reset', token, {
      token: resetToken,
      password: NEW_PASSWORD,
    });

    expect(reset.statusCode).toBe(204);
  });
});

describe('every registered route is covered by the guard', () => {
  it('allows exactly the four routes the issue names (own sessions counted as one)', () => {
    expect([...PASSWORD_EXPIRED_ALLOWED_ROUTES].sort()).toEqual(
      [
        'DELETE /api/auth/sessions',
        'DELETE /api/auth/sessions/:id',
        'GET /api/auth/me',
        'GET /api/auth/sessions',
        'POST /api/auth/logout',
        'POST /api/auth/password/change',
      ].sort(),
    );
  });

  it('blocks every route that takes a session, except the allowed ones', async () => {
    const user = await userExpiringAt(EXPIRED_AT);
    const token = await sessionTokenFor(user.id);
    const document = app.swagger() as unknown as { paths: Record<string, Record<string, unknown>> };
    const routes = Object.entries(document.paths).flatMap(([path, operations]) =>
      Object.keys(operations).map((method) => ({
        method: method.toUpperCase(),
        // OpenAPI `{id}` back to Fastify's `:id`, the form the allow-list uses.
        route: path.replace(/\{(\w+)\}/g, ':$1'),
        url: path.replace(/\{\w+\}/g, PLACEHOLDER_ID),
      })),
    );
    expect(routes.length).toBeGreaterThan(200);

    const notCovered: string[] = [];
    for (const { method, route, url } of routes) {
      const key = `${method} ${route}`;
      if (PASSWORD_EXPIRED_ALLOWED_ROUTES.has(key)) continue;
      if (SESSION_FREE_ROUTES.has(key) || route.startsWith(PUBLIC_PREFIX)) continue;
      const response = await call(method, url, token, method === 'GET' ? undefined : {});
      const body = response.json<{ error?: { code?: string } }>();
      if (response.statusCode !== 403 || body.error?.code !== 'password_expired') {
        notCovered.push(`${key} -> ${response.statusCode} ${body.error?.code ?? ''}`);
      }
    }

    expect(notCovered).toEqual([]);
  });

  it('declares 403 on every route that takes a session', () => {
    const document = app.swagger() as unknown as {
      paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
    };
    const missing: string[] = [];
    for (const [path, operations] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(operations)) {
        const key = `${method.toUpperCase()} ${path.replace(/\{(\w+)\}/g, ':$1')}`;
        if (SESSION_FREE_ROUTES.has(key) || path.startsWith(PUBLIC_PREFIX)) continue;
        if (!('403' in operation.responses)) missing.push(key);
      }
    }
    expect(missing).toEqual([]);
  });

  it('names password_expired in the contract', () => {
    expect(JSON.stringify(app.swagger())).toContain('password_expired');
  });
});

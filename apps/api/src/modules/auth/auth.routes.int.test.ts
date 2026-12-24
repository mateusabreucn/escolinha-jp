import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser, type TestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { authSessions, users } from '../../db/schema/index.js';
import { createSession, revokeUserSessions } from './auth.service.js';
import { hashSessionToken } from './session-token.js';

const PASSWORD = 'senha-muito-segura';
const COOKIE = 'jp_session';
const DAY_MS = 24 * 60 * 60 * 1000;

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;

// Rate limits are per IP, so every test speaks from its own address unless it tests the limit.
let ipCounter = 0;
const nextIp = () => `10.0.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
let emailCounter = 0;
const nextEmail = (label = 'pessoa') => `${label}-${emailCounter++}@example.org`;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

function login(email: string, password: string, ip: string, headers: Record<string, string> = {}) {
  return app.inject({
    method: 'POST',
    url: '/api/auth/login',
    remoteAddress: ip,
    headers: { origin: TEST_APP_URL, 'user-agent': 'Vitest/1.0', ...headers },
    payload: { email, password },
  });
}

function sessionCookie(response: LightMyRequestResponse): string | undefined {
  return response.cookies.find((cookie) => cookie.name === COOKIE)?.value;
}

async function activeUser(overrides: { roles?: ('admin' | 'management' | 'coach')[] } = {}) {
  return createTestUser(connection.db, {
    email: nextEmail(),
    password: PASSWORD,
    fullName: 'Ana Souza',
    ...overrides,
  });
}

/** Opens a session straight through the service, as invite acceptance will. */
async function sessionFor(user: TestUser, ip = '10.200.0.1') {
  return createSession(connection.db, user.id, { ip, userAgent: 'Vitest/1.0' });
}

const withSession = (token: string) => ({ cookie: `${COOKIE}=${token}` });
const fromPanel = (token: string) => ({ ...withSession(token), origin: TEST_APP_URL });

async function sessionRow(id: string) {
  const [row] = await connection.db.select().from(authSessions).where(eq(authSessions.id, id));
  return row;
}

async function sessionsOf(userId: string) {
  return connection.db.select().from(authSessions).where(eq(authSessions.userId, userId));
}

const UNAUTHORIZED = { error: { code: 'unauthorized', message: expect.any(String) as string } };

describe('POST /api/auth/login', () => {
  it('logs in, sets the session cookie and returns the current user', async () => {
    const user = await activeUser({ roles: ['coach', 'management'] });
    const ip = nextIp();

    const response = await login(user.email, PASSWORD, ip);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      id: user.id,
      personId: user.personId,
      fullName: 'Ana Souza',
      email: user.email,
      // In STORED_ROLES order, whatever order they were granted in.
      roles: ['management', 'coach'],
      derived: { athleteIds: [], guardianOfAthleteIds: [] },
      passwordExpired: false,
    });

    const cookie = response.cookies.find((entry) => entry.name === COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
    expect(cookie?.domain).toBeUndefined();
    const expires = (cookie?.expires as Date).getTime();
    expect(Math.abs(expires - (Date.now() + 30 * DAY_MS))).toBeLessThan(60_000);

    const [session] = await sessionsOf(user.id);
    expect(session).toBeDefined();
    expect(session?.tokenHash).toBe(hashSessionToken(cookie?.value ?? ''));
    expect(session?.tokenHash).not.toBe(cookie?.value);
    expect(session?.ip).toBe(ip);
    expect(session?.userAgent).toBe('Vitest/1.0');
    expect(session?.revokedAt).toBeNull();
    expect(session?.lastUsedAt).not.toBeNull();
    expect(Math.abs((session?.expiresAt.getTime() ?? 0) - expires)).toBeLessThan(1000);
  });

  it('records last_login_at', async () => {
    const user = await activeUser();
    const before = Date.now();
    await login(user.email, PASSWORD, nextIp());
    const [row] = await connection.db.select().from(users).where(eq(users.id, user.id));
    expect(row?.lastLoginAt?.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });

  it('matches the email ignoring case and surrounding spaces', async () => {
    const user = await activeUser();
    const response = await login(`  ${user.email.toUpperCase()} `, PASSWORD, nextIp());
    expect(response.statusCode).toBe(200);
  });

  it('answers the same 401 for a wrong password and an unknown email, with no cookie', async () => {
    const user = await activeUser();

    const wrongPassword = await login(user.email, 'senha-errada-123', nextIp());
    const unknownEmail = await login(nextEmail('ninguem'), PASSWORD, nextIp());

    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(wrongPassword.json()).toEqual({
      error: { code: 'invalid_credentials', message: expect.any(String) as string },
    });
    expect(unknownEmail.body).toBe(wrongPassword.body);
    expect(sessionCookie(wrongPassword)).toBeUndefined();
    expect(sessionCookie(unknownEmail)).toBeUndefined();
    expect(await sessionsOf(user.id)).toHaveLength(0);
  });

  it('refuses invited and inactive users with the same 401', async () => {
    const reference = await login(nextEmail('ninguem'), PASSWORD, nextIp());
    const invited = await createTestUser(connection.db, { email: nextEmail() });
    const inactive = await createTestUser(connection.db, {
      email: nextEmail(),
      password: PASSWORD,
      status: 'inactive',
    });

    const invitedResponse = await login(invited.email, PASSWORD, nextIp());
    const inactiveResponse = await login(inactive.email, PASSWORD, nextIp());

    expect(invitedResponse.statusCode).toBe(401);
    expect(inactiveResponse.statusCode).toBe(401);
    expect(invitedResponse.body).toBe(reference.body);
    expect(inactiveResponse.body).toBe(reference.body);
    expect(await sessionsOf(inactive.id)).toHaveLength(0);
  });

  it.each([
    ['a missing password', { email: 'a@example.org' }],
    ['a malformed email', { email: 'not-an-email', password: PASSWORD }],
    ['a password over 128 characters', { email: 'a@example.org', password: 'x'.repeat(129) }],
  ])('answers 400 validation_failed for %s', async (_label, payload) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: nextIp(),
      headers: { origin: TEST_APP_URL },
      payload,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: { code: 'validation_failed', message: expect.any(String) as string },
    });
  });

  it('replaces the session the browser already had', async () => {
    const user = await activeUser();
    const previous = await sessionFor(user);

    const response = await login(user.email, PASSWORD, nextIp(), withSession(previous.token));

    expect(response.statusCode).toBe(200);
    expect((await sessionRow(previous.sessionId))?.revokedAt).not.toBeNull();
  });

  describe('Origin check (M3-D4)', () => {
    it.each([
      ['no Origin', {}],
      ['a foreign Origin', { origin: 'https://evil.example' }],
      ['the API origin instead of the panel', { origin: 'http://localhost:3000' }],
    ])('answers 403 with %s and creates no session', async (_label, headers) => {
      const user = await activeUser();
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: nextIp(),
        headers,
        payload: { email: user.email, password: PASSWORD },
      });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({
        error: { code: 'forbidden', message: expect.any(String) as string },
      });
      expect(sessionCookie(response)).toBeUndefined();
      expect(await sessionsOf(user.id)).toHaveLength(0);
    });
  });

  describe('rate limits (M3-D9)', () => {
    it('blocks an (email, IP) pair after 5 failures, identically for known and unknown emails', async () => {
      const user = await activeUser();
      const unknown = nextEmail('ninguem');
      // One IP per email keeps each under the per-IP limit (6 requests), so only the pair counter acts.
      const knownIp = nextIp();
      const unknownIp = nextIp();

      for (let attempt = 0; attempt < 5; attempt += 1) {
        expect((await login(user.email, 'senha-errada-123', knownIp)).statusCode).toBe(401);
        expect((await login(unknown, 'senha-errada-123', unknownIp)).statusCode).toBe(401);
      }
      // Even the right password is refused while the pair is blocked.
      const known = await login(user.email, PASSWORD, knownIp);
      const unknownResponse = await login(unknown, PASSWORD, unknownIp);

      expect(known.statusCode).toBe(429);
      expect(known.json()).toEqual({
        error: { code: 'rate_limited', message: expect.any(String) as string },
      });
      expect(unknownResponse.statusCode).toBe(429);
      expect(unknownResponse.body).toBe(known.body);
      expect(sessionCookie(known)).toBeUndefined();
    });

    it('does not lock the real user out from another IP', async () => {
      const user = await activeUser();
      const attackerIp = nextIp();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await login(user.email, 'senha-errada-123', attackerIp);
      }
      expect((await login(user.email, PASSWORD, attackerIp)).statusCode).toBe(429);
      expect((await login(user.email, PASSWORD, nextIp())).statusCode).toBe(200);
    });

    it('clears the pair counter on a successful login', async () => {
      const user = await activeUser();
      const ip = nextIp();
      for (let attempt = 0; attempt < 4; attempt += 1) {
        await login(user.email, 'senha-errada-123', ip);
      }
      expect((await login(user.email, PASSWORD, ip)).statusCode).toBe(200);
      for (let attempt = 0; attempt < 4; attempt += 1) {
        await login(user.email, 'senha-errada-123', ip);
      }
      // Ten requests from this IP so far, inside the per-IP limit; the pair has 4 failures, not 8.
      expect((await login(user.email, 'senha-errada-123', ip)).statusCode).toBe(401);
    });

    it('allows 10 logins a minute per IP, then answers the same 429 for known and unknown emails', async () => {
      const user = await activeUser();
      const ip = nextIp();
      for (let attempt = 0; attempt < 10; attempt += 1) {
        expect((await login(nextEmail('ninguem'), PASSWORD, ip)).statusCode).toBe(401);
      }

      const known = await login(user.email, PASSWORD, ip);
      const unknown = await login(nextEmail('ninguem'), PASSWORD, ip);

      expect(known.statusCode).toBe(429);
      expect(known.json()).toEqual({
        error: { code: 'rate_limited', message: expect.any(String) as string },
      });
      expect(unknown.statusCode).toBe(429);
      expect(unknown.body).toBe(known.body);
      expect(await sessionsOf(user.id)).toHaveLength(0);
      // Another IP is unaffected.
      expect((await login(user.email, PASSWORD, nextIp())).statusCode).toBe(200);
    });
  });
});

describe('GET /api/auth/me and the session hook', () => {
  it('returns the current user for a valid session, never cached', async () => {
    const user = await activeUser({ roles: ['admin'] });
    const { token } = await sessionFor(user);

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: withSession(token),
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({
      id: user.id,
      personId: user.personId,
      fullName: 'Ana Souza',
      email: user.email,
      roles: ['admin'],
      derived: { athleteIds: [], guardianOfAthleteIds: [] },
      derivedRoles: [],
      actingFor: [],
      coachId: null,
      coachedAthleteCount: 0,
      passwordExpiresAt: null,
      passwordExpired: false,
      hasPhoto: false,
    });
  });

  it('answers 401 without a session cookie', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual(UNAUTHORIZED);
  });

  it('answers 401 for a token that matches no session', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: withSession('not-a-real-token'),
    });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual(UNAUTHORIZED);
  });

  it('answers 401 for an expired session', async () => {
    const user = await activeUser();
    const { token, sessionId } = await sessionFor(user);
    await connection.db
      .update(authSessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(authSessions.id, sessionId));

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: withSession(token),
    });
    expect(response.statusCode).toBe(401);
  });

  it('answers 401 for a revoked session', async () => {
    const user = await activeUser();
    const { token, sessionId } = await sessionFor(user);
    await connection.db
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(eq(authSessions.id, sessionId));

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: withSession(token),
    });
    expect(response.statusCode).toBe(401);
  });

  it('answers 401 when the user is no longer active', async () => {
    const user = await activeUser();
    const { token } = await sessionFor(user);
    await connection.db.update(users).set({ status: 'inactive' }).where(eq(users.id, user.id));

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: withSession(token),
    });
    expect(response.statusCode).toBe(401);
  });

  it('slides the expiry to 30 days and resends the cookie after an hour without use', async () => {
    const user = await activeUser();
    const { token, sessionId } = await sessionFor(user);
    await connection.db
      .update(authSessions)
      .set({
        lastUsedAt: new Date(Date.now() - 61 * 60_000),
        expiresAt: new Date(Date.now() + DAY_MS),
      })
      .where(eq(authSessions.id, sessionId));

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: withSession(token),
    });

    expect(response.statusCode).toBe(200);
    const row = await sessionRow(sessionId);
    expect(Math.abs((row?.expiresAt.getTime() ?? 0) - (Date.now() + 30 * DAY_MS))).toBeLessThan(
      60_000,
    );
    expect(Date.now() - (row?.lastUsedAt?.getTime() ?? 0)).toBeLessThan(60_000);
    expect(sessionCookie(response)).toBe(token);
  });

  it('does not write the session again within the hour', async () => {
    const user = await activeUser();
    const { token, sessionId } = await sessionFor(user);
    const lastUsedAt = new Date(Date.now() - 10 * 60_000);
    const expiresAt = new Date(Date.now() + DAY_MS);
    await connection.db
      .update(authSessions)
      .set({ lastUsedAt, expiresAt })
      .where(eq(authSessions.id, sessionId));

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: withSession(token),
    });

    expect(response.statusCode).toBe(200);
    const row = await sessionRow(sessionId);
    expect(row?.lastUsedAt?.getTime()).toBe(lastUsedAt.getTime());
    expect(row?.expiresAt.getTime()).toBe(expiresAt.getTime());
    expect(sessionCookie(response)).toBeUndefined();
  });
});

describe('POST /api/auth/logout', () => {
  it('revokes this session, clears the cookie and answers 204', async () => {
    const user = await activeUser();
    const { token, sessionId } = await sessionFor(user);

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: fromPanel(token),
    });

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    const cleared = response.cookies.find((cookie) => cookie.name === COOKIE);
    expect(cleared?.value).toBe('');
    expect((cleared?.expires as Date).getTime()).toBeLessThanOrEqual(Date.now());
    expect((await sessionRow(sessionId))?.revokedAt).not.toBeNull();

    const after = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: withSession(token),
    });
    expect(after.statusCode).toBe(401);
  });

  it('answers 401 without a session', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { origin: TEST_APP_URL },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual(UNAUTHORIZED);
  });

  it('answers 403 without the panel Origin and keeps the session', async () => {
    const user = await activeUser();
    const { token, sessionId } = await sessionFor(user);

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { ...withSession(token), origin: 'https://evil.example' },
    });

    expect(response.statusCode).toBe(403);
    expect((await sessionRow(sessionId))?.revokedAt).toBeNull();
  });
});

describe('GET /api/auth/sessions', () => {
  it("lists only the user's own active sessions and flags the current one", async () => {
    const user = await activeUser();
    const other = await activeUser();
    const current = await sessionFor(user, '10.201.0.1');
    const second = await sessionFor(user, '10.201.0.2');
    const revoked = await sessionFor(user, '10.201.0.3');
    await sessionFor(other, '10.201.0.4');
    await connection.db
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(eq(authSessions.id, revoked.sessionId));

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/sessions',
      headers: withSession(current.token),
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = response.json<{ sessions: Record<string, unknown>[] }>();
    expect(body.sessions).toHaveLength(2);
    expect(body.sessions).toEqual(
      expect.arrayContaining([
        {
          id: current.sessionId,
          createdAt: expect.any(String) as string,
          lastUsedAt: expect.any(String) as string,
          ip: '10.201.0.1',
          userAgent: 'Vitest/1.0',
          current: true,
        },
        expect.objectContaining({ id: second.sessionId, ip: '10.201.0.2', current: false }),
      ]),
    );
    expect(JSON.stringify(body)).not.toMatch(/tokenHash|token_hash/);
  });

  it('answers 401 without a session', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/auth/sessions' });
    expect(response.statusCode).toBe(401);
  });
});

describe('DELETE /api/auth/sessions/:id', () => {
  it('revokes one of the user’s other sessions', async () => {
    const user = await activeUser();
    const current = await sessionFor(user);
    const phone = await sessionFor(user);

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/auth/sessions/${phone.sessionId}`,
      headers: fromPanel(current.token),
    });

    expect(response.statusCode).toBe(204);
    expect((await sessionRow(phone.sessionId))?.revokedAt).not.toBeNull();
    expect((await sessionRow(current.sessionId))?.revokedAt).toBeNull();
  });

  it('revoking the current session ends it and clears the cookie', async () => {
    const user = await activeUser();
    const current = await sessionFor(user);

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/auth/sessions/${current.sessionId}`,
      headers: fromPanel(current.token),
    });

    expect(response.statusCode).toBe(204);
    expect(sessionCookie(response)).toBe('');
    expect((await sessionRow(current.sessionId))?.revokedAt).not.toBeNull();
  });

  it("answers 404 for another user's session and leaves it untouched", async () => {
    const user = await activeUser();
    const victim = await activeUser({ roles: ['admin'] });
    const current = await sessionFor(user);
    const victimSession = await sessionFor(victim);
    const before = await sessionRow(victimSession.sessionId);

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/auth/sessions/${victimSession.sessionId}`,
      headers: fromPanel(current.token),
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: 'not_found', message: expect.any(String) as string },
    });
    expect(await sessionRow(victimSession.sessionId)).toEqual(before);
  });

  it('answers 404 for an id that matches no session', async () => {
    const user = await activeUser();
    const current = await sessionFor(user);
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/auth/sessions/00000000-0000-4000-8000-000000000000',
      headers: fromPanel(current.token),
    });
    expect(response.statusCode).toBe(404);
  });

  it('answers 400 for an id that is not a UUID', async () => {
    const user = await activeUser();
    const current = await sessionFor(user);
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/auth/sessions/not-a-uuid',
      headers: fromPanel(current.token),
    });
    expect(response.statusCode).toBe(400);
  });

  it('answers 401 without a session', async () => {
    const user = await activeUser();
    const target = await sessionFor(user);
    const response = await app.inject({
      method: 'DELETE',
      url: `/api/auth/sessions/${target.sessionId}`,
      headers: { origin: TEST_APP_URL },
    });
    expect(response.statusCode).toBe(401);
    expect((await sessionRow(target.sessionId))?.revokedAt).toBeNull();
  });

  it('answers 403 without the panel Origin and revokes nothing', async () => {
    const user = await activeUser();
    const current = await sessionFor(user);
    const phone = await sessionFor(user);
    const response = await app.inject({
      method: 'DELETE',
      url: `/api/auth/sessions/${phone.sessionId}`,
      headers: withSession(current.token),
    });
    expect(response.statusCode).toBe(403);
    expect((await sessionRow(phone.sessionId))?.revokedAt).toBeNull();
  });
});

describe('DELETE /api/auth/sessions', () => {
  it('revokes every other session of the user and keeps the current one', async () => {
    const user = await activeUser();
    const other = await activeUser();
    const current = await sessionFor(user);
    const phone = await sessionFor(user);
    const tablet = await sessionFor(user);
    const otherSession = await sessionFor(other);

    const response = await app.inject({
      method: 'DELETE',
      url: '/api/auth/sessions',
      headers: fromPanel(current.token),
    });

    expect(response.statusCode).toBe(204);
    expect((await sessionRow(phone.sessionId))?.revokedAt).not.toBeNull();
    expect((await sessionRow(tablet.sessionId))?.revokedAt).not.toBeNull();
    expect((await sessionRow(current.sessionId))?.revokedAt).toBeNull();
    expect((await sessionRow(otherSession.sessionId))?.revokedAt).toBeNull();

    const stillIn = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: withSession(current.token),
    });
    expect(stillIn.statusCode).toBe(200);
  });

  it('answers 401 without a session', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/auth/sessions',
      headers: { origin: TEST_APP_URL },
    });
    expect(response.statusCode).toBe(401);
  });

  it('answers 403 without the panel Origin and revokes nothing', async () => {
    const user = await activeUser();
    const current = await sessionFor(user);
    const phone = await sessionFor(user);
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/auth/sessions',
      headers: withSession(current.token),
    });
    expect(response.statusCode).toBe(403);
    expect((await sessionRow(phone.sessionId))?.revokedAt).toBeNull();
  });
});

describe('session service (used by invite acceptance, password reset and deactivation)', () => {
  it('createSession stores only the token hash and drops an IP that is not an address', async () => {
    const user = await activeUser();
    const created = await createSession(connection.db, user.id, {
      ip: 'not-an-ip',
      userAgent: 'x'.repeat(600),
    });

    const row = await sessionRow(created.sessionId);
    expect(row?.tokenHash).toBe(hashSessionToken(created.token));
    expect(row?.ip).toBeNull();
    expect(row?.userAgent).toHaveLength(512);
    expect(row?.expiresAt.getTime()).toBe(created.expiresAt.getTime());
  });

  it('revokeUserSessions with no exception ends every session of that user only', async () => {
    const user = await activeUser();
    const other = await activeUser();
    const first = await sessionFor(user);
    const second = await sessionFor(user);
    const untouched = await sessionFor(other);

    expect(await revokeUserSessions(connection.db, user.id)).toBe(2);

    expect((await sessionRow(first.sessionId))?.revokedAt).not.toBeNull();
    expect((await sessionRow(second.sessionId))?.revokedAt).not.toBeNull();
    expect((await sessionRow(untouched.sessionId))?.revokedAt).toBeNull();
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: withSession(first.token),
    });
    expect(response.statusCode).toBe(401);
  });
});

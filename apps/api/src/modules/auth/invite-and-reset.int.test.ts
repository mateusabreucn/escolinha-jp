import { Writable } from 'node:stream';
import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { passwordProblem } from '@escolinha/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser, type TestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { authSessions, emailOutbox, users, userTokens } from '../../db/schema/index.js';
import { createSession } from './auth.service.js';
import { verifyPassword } from './password.js';
import { hashSessionToken } from './session-token.js';
import { consumeUserToken, createUserToken } from './user-tokens.service.js';

const PASSWORD = 'Senha-Senha-1';
const NEW_PASSWORD = 'Outra-outra-2';
const COOKIE = 'jp_session';
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;

// Rate limits are per IP, so every test speaks from its own address unless it tests the limit.
let ipCounter = 0;
const nextIp = () => `10.1.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
let emailCounter = 0;
const nextEmail = (label = 'pessoa') => `${label}-${emailCounter++}@example.org`;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  // The worker is off: it would flip queued rows to sent between two reads of the outbox.
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    email: { worker: false },
  });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

type TokenType = 'invite' | 'password_reset';

/** Mints a token through the service, as `POST /users` and forgot password do. */
function mintToken(userId: string, type: TokenType, now?: Date): Promise<string> {
  return connection.db.transaction((tx) => createUserToken(tx, userId, type, now));
}

function invitedUser(email = nextEmail('convidada')): Promise<TestUser> {
  return createTestUser(connection.db, { email, fullName: 'Bia Lima' });
}

function activeUser(email = nextEmail('ativa')): Promise<TestUser> {
  return createTestUser(connection.db, { email, password: PASSWORD, fullName: 'Ana Souza' });
}

function post(url: string, payload: unknown, ip = nextIp(), headers: Record<string, string> = {}) {
  return app.inject({
    method: 'POST',
    url,
    remoteAddress: ip,
    headers: { origin: TEST_APP_URL, 'user-agent': 'Vitest/1.0', ...headers },
    payload: payload as Record<string, unknown>,
  });
}

const accept = (token: string, password: string, ip?: string, headers?: Record<string, string>) =>
  post('/api/auth/invite/accept', { token, password }, ip, headers);
const forgot = (email: string, ip?: string) => post('/api/auth/password/forgot', { email }, ip);
const reset = (token: string, password: string, ip?: string, headers?: Record<string, string>) =>
  post('/api/auth/password/reset', { token, password }, ip, headers);

function sessionCookie(response: LightMyRequestResponse): string | undefined {
  return response.cookies.find((cookie) => cookie.name === COOKIE)?.value;
}

function me(token: string) {
  return app.inject({
    method: 'GET',
    url: '/api/auth/me',
    headers: { cookie: `${COOKIE}=${token}` },
  });
}

async function userRow(userId: string) {
  const [row] = await connection.db.select().from(users).where(eq(users.id, userId));
  if (!row) throw new Error('user not found');
  return row;
}

async function tokensOf(userId: string) {
  return connection.db
    .select()
    .from(userTokens)
    .where(eq(userTokens.userId, userId))
    .orderBy(asc(userTokens.createdAt));
}

async function outboxTo(email: string) {
  return connection.db
    .select()
    .from(emailOutbox)
    .where(eq(emailOutbox.toEmail, email))
    .orderBy(asc(emailOutbox.createdAt));
}

/** Everything the three routes can change for one user. */
async function snapshot(user: TestUser) {
  return {
    user: await userRow(user.id),
    tokens: await tokensOf(user.id),
    sessions: await connection.db
      .select()
      .from(authSessions)
      .where(eq(authSessions.userId, user.id))
      .orderBy(asc(authSessions.createdAt)),
    outbox: await outboxTo(user.email),
  };
}

const INVALID_TOKEN = { error: { code: 'invalid_token', message: expect.any(String) as string } };

/** Mateus's rule (2026-11-24): 8 to 128 characters, upper, lower, digit, special, not the email. */
const WEAK_PASSWORDS: [string, string][] = [
  ['7 characters', 'Aa1!aaa'],
  ['129 characters', `Aa1!${'a'.repeat(125)}`],
  ['no uppercase letter', 'senha-forte-1'],
  ['no lowercase letter', 'SENHA-FORTE-1'],
  ['no digit', 'Senha-Forte-!'],
  ['no special character', 'SenhaForte123'],
  ['nothing but spaces', '        '],
  ['nothing at all', ''],
];

/** The body the panel shows as is: weak_password with a pt-BR message naming what is missing. */
const weak = (password: string, email?: string) => ({
  error: { code: 'weak_password', message: passwordProblem(password, email) },
});

const EQUALS_EMAIL = {
  error: { code: 'weak_password', message: 'A senha não pode ser igual ao seu e-mail.' },
};

/** The login email typed back with an upper-case first letter: meets every other requirement. */
const sameAsEmail = (email: string) => `${email.charAt(0).toUpperCase()}${email.slice(1)}`;

describe('token service (M3-D6)', () => {
  it('returns a 32-byte base64url token and stores only its SHA-256', async () => {
    const user = await invitedUser();

    const token = await mintToken(user.id, 'invite');

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [row] = await tokensOf(user.id);
    expect(row?.tokenHash).toBe(hashSessionToken(token));
    expect(row?.tokenHash).not.toContain(token);
    expect(row?.type).toBe('invite');
    expect(row?.usedAt).toBeNull();
  });

  it('expires an invite after 7 days and a reset after 1 hour', async () => {
    const user = await activeUser();
    const now = new Date();

    await mintToken(user.id, 'invite', now);
    await mintToken(user.id, 'password_reset', now);

    const rows = await tokensOf(user.id);
    const invite = rows.find((row) => row.type === 'invite');
    const passwordReset = rows.find((row) => row.type === 'password_reset');
    expect(invite?.expiresAt.getTime()).toBe(now.getTime() + 7 * DAY_MS);
    expect(passwordReset?.expiresAt.getTime()).toBe(now.getTime() + HOUR_MS);
  });

  it('consumes a token once and returns its user', async () => {
    const user = await invitedUser();
    const token = await mintToken(user.id, 'invite');

    const userId = await connection.db.transaction((tx) => consumeUserToken(tx, token, 'invite'));

    expect(userId).toBe(user.id);
    const [row] = await tokensOf(user.id);
    expect(row?.usedAt).not.toBeNull();
    await expect(
      connection.db.transaction((tx) => consumeUserToken(tx, token, 'invite')),
    ).rejects.toMatchObject({ statusCode: 400, code: 'invalid_token' });
  });

  it('refuses a token of another type without consuming it', async () => {
    const user = await activeUser();
    const token = await mintToken(user.id, 'password_reset');

    await expect(
      connection.db.transaction((tx) => consumeUserToken(tx, token, 'invite')),
    ).rejects.toMatchObject({ statusCode: 400, code: 'invalid_token' });
    const [row] = await tokensOf(user.id);
    expect(row?.usedAt).toBeNull();
  });

  it("invalidates the user's unused tokens of the same type, and only those", async () => {
    const user = await activeUser();
    const other = await activeUser();
    const firstReset = await mintToken(user.id, 'password_reset');
    const invite = await mintToken(user.id, 'invite');
    const othersReset = await mintToken(other.id, 'password_reset');

    const secondReset = await mintToken(user.id, 'password_reset');

    const consume = (token: string, type: TokenType) =>
      connection.db.transaction((tx) => consumeUserToken(tx, token, type));
    await expect(consume(firstReset, 'password_reset')).rejects.toMatchObject({
      code: 'invalid_token',
    });
    await expect(consume(secondReset, 'password_reset')).resolves.toBe(user.id);
    await expect(consume(invite, 'invite')).resolves.toBe(user.id);
    await expect(consume(othersReset, 'password_reset')).resolves.toBe(other.id);
  });
});

describe('POST /api/auth/invite/accept', () => {
  it('sets the password, activates the user, consumes the token and logs in', async () => {
    const user = await invitedUser();
    const token = await mintToken(user.id, 'invite');
    const ip = nextIp();

    const response = await accept(token, PASSWORD, ip);

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({
      id: user.id,
      personId: user.personId,
      fullName: 'Bia Lima',
      email: user.email,
      roles: [],
      derived: { athleteIds: [], guardianOfAthleteIds: [] },
      passwordExpired: false,
    });

    const row = await userRow(user.id);
    expect(row.status).toBe('active');
    expect(await verifyPassword(row.passwordHash, PASSWORD)).toBe(true);
    expect(row.lastLoginAt).not.toBeNull();
    const [tokenRow] = await tokensOf(user.id);
    expect(tokenRow?.usedAt).not.toBeNull();

    const cookie = response.cookies.find((entry) => entry.name === COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
    const session = await me(cookie?.value ?? '');
    expect(session.statusCode).toBe(200);
    expect(session.json()).toMatchObject({ id: user.id });
    const [sessionRow] = await connection.db
      .select()
      .from(authSessions)
      .where(eq(authSessions.userId, user.id));
    expect(sessionRow?.ip).toBe(ip);
  });

  it('lets the user log in with the new password afterwards', async () => {
    const user = await invitedUser();
    await accept(await mintToken(user.id, 'invite'), PASSWORD);

    const login = await post('/api/auth/login', { email: user.email, password: PASSWORD });

    expect(login.statusCode).toBe(200);
  });

  describe('refuses with one invalid_token answer and changes nothing', () => {
    it.each<[string, (user: TestUser) => Promise<string>]>([
      ['a garbage token', () => Promise.resolve('nao-e-um-token-de-verdade')],
      ['a well-formed token that was never issued', () => Promise.resolve('A'.repeat(43))],
      [
        'an expired token',
        (user) => mintToken(user.id, 'invite', new Date(Date.now() - 7 * DAY_MS - 60_000)),
      ],
      ['a password reset token', (user) => mintToken(user.id, 'password_reset')],
      [
        'an older token replaced by a newer invite',
        async (user) => {
          const older = await mintToken(user.id, 'invite');
          await mintToken(user.id, 'invite');
          return older;
        },
      ],
    ])('%s', async (_label, tokenFor) => {
      const user = await invitedUser();
      const token = await tokenFor(user);
      const before = await snapshot(user);

      const response = await accept(token, PASSWORD);

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual(INVALID_TOKEN);
      expect(sessionCookie(response)).toBeUndefined();
      expect(await snapshot(user)).toEqual(before);
    });

    it('an already used token', async () => {
      const user = await invitedUser();
      const token = await mintToken(user.id, 'invite');
      expect((await accept(token, PASSWORD)).statusCode).toBe(200);
      const before = await snapshot(user);

      const response = await accept(token, NEW_PASSWORD);

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual(INVALID_TOKEN);
      expect(sessionCookie(response)).toBeUndefined();
      expect(await snapshot(user)).toEqual(before);
    });

    it.each(['active', 'inactive'] as const)(
      'a valid invite for a user who is already %s',
      async (status) => {
        const user = await invitedUser();
        const token = await mintToken(user.id, 'invite');
        await connection.db.update(users).set({ status }).where(eq(users.id, user.id));
        const before = await snapshot(user);

        const response = await accept(token, PASSWORD);

        expect(response.statusCode).toBe(400);
        expect(response.json()).toEqual(INVALID_TOKEN);
        expect(sessionCookie(response)).toBeUndefined();
        expect(await snapshot(user)).toEqual(before);
      },
    );

    it('answers every invalid token with the same body', async () => {
      const user = await invitedUser();
      const resetToken = await mintToken(user.id, 'password_reset');
      const expired = await mintToken(user.id, 'invite', new Date(Date.now() - 8 * DAY_MS));

      const bodies = new Set(
        await Promise.all(
          ['lixo', resetToken, expired].map(async (token) => (await accept(token, PASSWORD)).body),
        ),
      );

      expect(bodies.size).toBe(1);
    });
  });

  it.each(WEAK_PASSWORDS)(
    'rejects a password with %s: 400 weak_password naming the rule, token kept',
    async (_label, password) => {
      const user = await invitedUser();
      const token = await mintToken(user.id, 'invite');
      const before = await snapshot(user);

      const response = await accept(token, password);

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual(weak(password));
      expect(sessionCookie(response)).toBeUndefined();
      expect(await snapshot(user)).toEqual(before);
    },
  );

  it('rejects a password equal to the email with 400 and keeps the token', async () => {
    const user = await invitedUser(nextEmail('igual'));
    const token = await mintToken(user.id, 'invite');
    const before = await snapshot(user);

    const response = await accept(token, sameAsEmail(user.email));

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual(EQUALS_EMAIL);
    expect(sessionCookie(response)).toBeUndefined();
    expect(await snapshot(user)).toEqual(before);
    // The token still works with an acceptable password.
    expect((await accept(token, PASSWORD)).statusCode).toBe(200);
  });

  it('rejects a body without a token with 400', async () => {
    const response = await post('/api/auth/invite/accept', { password: PASSWORD });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'validation_failed' } });
  });

  it('replaces the session the browser already carried', async () => {
    const someone = await activeUser();
    const previous = await createSession(connection.db, someone.id, {
      ip: null,
      userAgent: null,
    });
    const user = await invitedUser();

    const response = await accept(await mintToken(user.id, 'invite'), PASSWORD, nextIp(), {
      cookie: `${COOKIE}=${previous.token}`,
    });

    expect(response.statusCode).toBe(200);
    expect((await me(previous.token)).statusCode).toBe(401);
  });
});

describe('POST /api/auth/password/forgot (M3-D8)', () => {
  it('queues a reset email for an active user, holding only the token', async () => {
    const user = await activeUser();

    const response = await forgot(user.email);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    const outbox = await outboxTo(user.email);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.template).toBe('password_reset');
    const payload = outbox[0]?.payload as { token: string };
    expect(Object.keys(payload)).toEqual(['token']);
    const tokens = await tokensOf(user.id);
    expect(tokens).toHaveLength(1);
    expect(tokens[0]?.type).toBe('password_reset');
    expect(tokens[0]?.tokenHash).toBe(hashSessionToken(payload.token));
  });

  it('matches the email ignoring case and surrounding spaces', async () => {
    const user = await activeUser();

    const response = await forgot(`  ${user.email.toUpperCase()} `);

    expect(response.statusCode).toBe(204);
    expect(await outboxTo(user.email)).toHaveLength(1);
  });

  it('sends an invited user a fresh invite and invalidates the old one', async () => {
    const user = await invitedUser();
    const oldInvite = await mintToken(user.id, 'invite');

    const response = await forgot(user.email);

    expect(response.statusCode).toBe(204);
    const outbox = await outboxTo(user.email);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.template).toBe('invite');
    const freshInvite = (outbox[0]?.payload as { token: string }).token;
    expect((await accept(oldInvite, PASSWORD)).json()).toEqual(INVALID_TOKEN);
    expect((await accept(freshInvite, PASSWORD)).statusCode).toBe(200);
  });

  it('queues nothing for an inactive user', async () => {
    const user = await createTestUser(connection.db, {
      email: nextEmail('inativa'),
      password: PASSWORD,
      status: 'inactive',
    });
    const before = await snapshot(user);

    const response = await forgot(user.email);

    expect(response.statusCode).toBe(204);
    expect(await snapshot(user)).toEqual(before);
  });

  it('queues nothing for an unknown email', async () => {
    const email = nextEmail('ninguem');

    const response = await forgot(email);

    expect(response.statusCode).toBe(204);
    expect(await outboxTo(email)).toHaveLength(0);
  });

  it('answers active, invited, inactive and unknown emails identically', async () => {
    const active = await activeUser();
    const invited = await invitedUser();
    const inactive = await createTestUser(connection.db, {
      email: nextEmail('inativa'),
      password: PASSWORD,
      status: 'inactive',
    });

    const responses = await Promise.all(
      [active.email, invited.email, inactive.email, nextEmail('ninguem')].map((email) =>
        forgot(email),
      ),
    );

    const shapes = responses.map((response) => ({
      status: response.statusCode,
      body: response.body,
      cookies: response.cookies,
      contentType: response.headers['content-type'],
      cacheControl: response.headers['cache-control'],
    }));
    expect(shapes[0]).toEqual({
      status: 204,
      body: '',
      cookies: [],
      contentType: undefined,
      cacheControl: 'no-store',
    });
    for (const shape of shapes) expect(shape).toEqual(shapes[0]);
  });

  it('rejects a malformed email with 400', async () => {
    const response = await forgot('nao-e-email');
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'validation_failed' } });
  });
});

describe('POST /api/auth/password/reset', () => {
  it('sets the new password, consumes the token, revokes every session and answers 204', async () => {
    const user = await activeUser();
    const first = await createSession(connection.db, user.id, { ip: null, userAgent: null });
    const second = await createSession(connection.db, user.id, { ip: null, userAgent: null });
    const token = await mintToken(user.id, 'password_reset');

    const response = await reset(token, NEW_PASSWORD, nextIp(), {
      cookie: `${COOKIE}=${first.token}`,
    });

    expect(response.statusCode).toBe(204);
    expect(response.headers['cache-control']).toBe('no-store');
    // The browser's cookie is cleared: its session no longer exists.
    expect(response.cookies.find((entry) => entry.name === COOKIE)?.value).toBe('');
    expect((await me(first.token)).statusCode).toBe(401);
    expect((await me(second.token)).statusCode).toBe(401);
    const sessions = await connection.db
      .select()
      .from(authSessions)
      .where(eq(authSessions.userId, user.id));
    expect(sessions.every((session) => session.revokedAt !== null)).toBe(true);

    const row = await userRow(user.id);
    expect(row.status).toBe('active');
    expect(await verifyPassword(row.passwordHash, NEW_PASSWORD)).toBe(true);
    const [tokenRow] = await tokensOf(user.id);
    expect(tokenRow?.usedAt).not.toBeNull();
  });

  it('makes the old password stop working and the new one work', async () => {
    const user = await activeUser();
    await reset(await mintToken(user.id, 'password_reset'), NEW_PASSWORD);

    const oldLogin = await post('/api/auth/login', { email: user.email, password: PASSWORD });
    const newLogin = await post('/api/auth/login', { email: user.email, password: NEW_PASSWORD });

    expect(oldLogin.statusCode).toBe(401);
    expect(newLogin.statusCode).toBe(200);
  });

  it('works end to end from the forgot password email', async () => {
    const user = await activeUser();
    await forgot(user.email);
    const [email] = await outboxTo(user.email);
    const token = (email?.payload as { token: string }).token;

    expect((await reset(token, NEW_PASSWORD)).statusCode).toBe(204);
  });

  describe('refuses with one invalid_token answer and changes nothing', () => {
    it.each<[string, (user: TestUser) => Promise<string>]>([
      ['a garbage token', () => Promise.resolve('nao-e-um-token-de-verdade')],
      [
        'an expired token',
        (user) => mintToken(user.id, 'password_reset', new Date(Date.now() - HOUR_MS - 60_000)),
      ],
      ['an invite token', (user) => mintToken(user.id, 'invite')],
      [
        'an older token replaced by a newer reset',
        async (user) => {
          const older = await mintToken(user.id, 'password_reset');
          await mintToken(user.id, 'password_reset');
          return older;
        },
      ],
    ])('%s', async (_label, tokenFor) => {
      const user = await activeUser();
      const session = await createSession(connection.db, user.id, { ip: null, userAgent: null });
      const token = await tokenFor(user);
      const before = await snapshot(user);

      const response = await reset(token, NEW_PASSWORD);

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual(INVALID_TOKEN);
      expect(await snapshot(user)).toEqual(before);
      expect((await me(session.token)).statusCode).toBe(200);
    });

    it('an already used token', async () => {
      const user = await activeUser();
      const token = await mintToken(user.id, 'password_reset');
      expect((await reset(token, NEW_PASSWORD)).statusCode).toBe(204);
      const before = await snapshot(user);

      const response = await reset(token, 'Mais-mais-3');

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual(INVALID_TOKEN);
      expect(await snapshot(user)).toEqual(before);
    });

    it.each(['invited', 'inactive'] as const)(
      'a valid reset token for a user who is now %s',
      async (status) => {
        const user = await activeUser();
        const token = await mintToken(user.id, 'password_reset');
        await connection.db.update(users).set({ status }).where(eq(users.id, user.id));
        const before = await snapshot(user);

        const response = await reset(token, NEW_PASSWORD);

        expect(response.statusCode).toBe(400);
        expect(response.json()).toEqual(INVALID_TOKEN);
        expect(await snapshot(user)).toEqual(before);
      },
    );
  });

  it('rejects a password equal to the email with 400 and keeps the token', async () => {
    const user = await activeUser(nextEmail('igual'));
    const token = await mintToken(user.id, 'password_reset');
    const before = await snapshot(user);

    const response = await reset(token, sameAsEmail(user.email));

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual(EQUALS_EMAIL);
    expect(await snapshot(user)).toEqual(before);
  });

  it.each(WEAK_PASSWORDS)(
    'rejects a password with %s: 400 weak_password naming the rule, token kept',
    async (_label, password) => {
      const user = await activeUser();
      const session = await createSession(connection.db, user.id, { ip: null, userAgent: null });
      const token = await mintToken(user.id, 'password_reset');
      const before = await snapshot(user);

      const response = await reset(token, password);

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual(weak(password));
      expect(await snapshot(user)).toEqual(before);
      expect((await me(session.token)).statusCode).toBe(200);
      // The token still works with an acceptable password.
      expect((await reset(token, NEW_PASSWORD)).statusCode).toBe(204);
    },
  );

  it('rejects a body without a password with 400 validation_failed', async () => {
    const response = await post('/api/auth/password/reset', { token: 'x' });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'validation_failed' } });
  });
});

describe('Origin check (M3-D4)', () => {
  it.each([
    ['/api/auth/invite/accept', { token: 'x', password: PASSWORD }],
    ['/api/auth/password/forgot', { email: 'alguem@example.org' }],
    ['/api/auth/password/reset', { token: 'x', password: PASSWORD }],
  ])('answers 403 on %s without a matching Origin', async (url, payload) => {
    for (const headers of [{}, { origin: 'https://evil.example' }]) {
      const response = await app.inject({
        method: 'POST',
        url,
        remoteAddress: nextIp(),
        headers,
        payload,
      });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
    }
  });

  it('changes nothing when a forged reset carries a real token', async () => {
    const user = await activeUser();
    const token = await mintToken(user.id, 'password_reset');
    const before = await snapshot(user);

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/password/reset',
      remoteAddress: nextIp(),
      headers: { origin: 'https://evil.example' },
      payload: { token, password: NEW_PASSWORD },
    });

    expect(response.statusCode).toBe(403);
    expect(await snapshot(user)).toEqual(before);
  });
});

describe('rate limits (M3-D9)', () => {
  const RATE_LIMITED = { error: { code: 'rate_limited', message: expect.any(String) as string } };

  it('allows 5 forgot password requests an hour per IP, then answers 429 and queues nothing', async () => {
    const ip = nextIp();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await forgot(nextEmail('ninguem'), ip)).statusCode).toBe(204);
    }
    const user = await activeUser();

    const limited = await forgot(user.email, ip);

    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual(RATE_LIMITED);
    expect(await outboxTo(user.email)).toHaveLength(0);
    expect((await forgot(user.email, nextIp())).statusCode).toBe(204);
  });

  it('allows 10 invite acceptances an hour per IP, then answers 429 and changes nothing', async () => {
    const ip = nextIp();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await accept('lixo', PASSWORD, ip)).statusCode).toBe(400);
    }
    const user = await invitedUser();
    const token = await mintToken(user.id, 'invite');
    const before = await snapshot(user);

    const limited = await accept(token, PASSWORD, ip);

    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual(RATE_LIMITED);
    expect(await snapshot(user)).toEqual(before);
    expect((await accept(token, PASSWORD, nextIp())).statusCode).toBe(200);
  });

  it('allows 10 password resets an hour per IP, then answers 429 and changes nothing', async () => {
    const ip = nextIp();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await reset('lixo', NEW_PASSWORD, ip)).statusCode).toBe(400);
    }
    const user = await activeUser();
    const token = await mintToken(user.id, 'password_reset');
    const before = await snapshot(user);

    const limited = await reset(token, NEW_PASSWORD, ip);

    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual(RATE_LIMITED);
    expect(await snapshot(user)).toEqual(before);
    expect((await reset(token, NEW_PASSWORD, nextIp())).statusCode).toBe(204);
  });

  it('counts each route separately', async () => {
    const ip = nextIp();
    for (let attempt = 0; attempt < 10; attempt += 1) await accept('lixo', PASSWORD, ip);

    expect((await reset('lixo', NEW_PASSWORD, ip)).statusCode).toBe(400);
    expect((await forgot(nextEmail('ninguem'), ip)).statusCode).toBe(204);
  });
});

describe('logs', () => {
  it('never contain a token or a password, even at debug level', async () => {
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
      logStream,
    });
    try {
      const send = (url: string, payload: Record<string, string>) =>
        loggedApp.inject({
          method: 'POST',
          url,
          remoteAddress: nextIp(),
          headers: { origin: TEST_APP_URL },
          payload,
        });
      const invited = await invitedUser();
      const inviteToken = await mintToken(invited.id, 'invite');
      const active = await activeUser();

      await send('/api/auth/invite/accept', { token: inviteToken, password: PASSWORD });
      await send('/api/auth/invite/accept', { token: inviteToken, password: 'Reuso-reuso-4' });
      await send('/api/auth/password/forgot', { email: active.email });
      const [email] = await outboxTo(active.email);
      const resetToken = (email?.payload as { token: string }).token;
      await send('/api/auth/password/reset', { token: resetToken, password: NEW_PASSWORD });
      await send('/api/auth/password/reset', { token: resetToken, password: 'Reuso-reuso-4' });

      const log = lines.join('');
      // The requests were logged, so the check below looks at real output.
      expect(log).toContain('/api/auth/password/reset');
      for (const secret of [inviteToken, resetToken, PASSWORD, NEW_PASSWORD, 'Reuso-reuso-4']) {
        expect(log).not.toContain(secret);
      }
    } finally {
      await loggedApp.close();
    }
  });
});

describe('one token used by several requests at once', () => {
  const PARALLEL = 6;

  it('lets an invite succeed exactly once, with one session and one active user', async () => {
    const user = await invitedUser();
    const token = await mintToken(user.id, 'invite');

    const responses = await Promise.all(
      Array.from({ length: PARALLEL }, () => accept(token, PASSWORD)),
    );

    const winners = responses.filter((response) => response.statusCode === 200);
    const losers = responses.filter((response) => response.statusCode !== 200);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(PARALLEL - 1);
    for (const loser of losers) {
      expect(loser.statusCode).toBe(400);
      expect(loser.json()).toEqual(INVALID_TOKEN);
      expect(sessionCookie(loser)).toBeUndefined();
    }
    const sessions = await connection.db
      .select()
      .from(authSessions)
      .where(eq(authSessions.userId, user.id));
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.revokedAt).toBeNull();
    expect(sessionCookie(winners[0] as LightMyRequestResponse)).toBeDefined();
    expect((await userRow(user.id)).status).toBe('active');
    const [tokenRow] = await tokensOf(user.id);
    expect(tokenRow?.usedAt).not.toBeNull();
  });

  it('lets a reset succeed exactly once and stores only the winning password', async () => {
    const user = await activeUser();
    const token = await mintToken(user.id, 'password_reset');
    const passwords = Array.from({ length: PARALLEL }, (_, index) => `Nova-senha-${index}A`);

    const responses = await Promise.all(passwords.map((password) => reset(token, password)));

    const winnerIndex = responses.findIndex((response) => response.statusCode === 204);
    expect(responses.filter((response) => response.statusCode === 204)).toHaveLength(1);
    responses.forEach((response, index) => {
      if (index === winnerIndex) return;
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual(INVALID_TOKEN);
    });
    const row = await userRow(user.id);
    expect(await verifyPassword(row.passwordHash, passwords[winnerIndex] ?? '')).toBe(true);
    for (const [index, password] of passwords.entries()) {
      if (index !== winnerIndex) {
        expect(await verifyPassword(row.passwordHash, password)).toBe(false);
      }
    }
    const [tokenRow] = await tokensOf(user.id);
    expect(tokenRow?.usedAt).not.toBeNull();
  });
});

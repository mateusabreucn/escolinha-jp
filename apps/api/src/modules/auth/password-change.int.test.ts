import { Writable } from 'node:stream';
import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { passwordProblem } from '@escolinha/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser, type TestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  auditLogs,
  authSessions,
  passwordHistory,
  users,
  userTokens,
} from '../../db/schema/index.js';
import { createSession } from './auth.service.js';
import { acceptInvite, resetPassword } from './credentials.service.js';
import { verifyPassword } from './password.js';
import { createUserToken } from './user-tokens.service.js';

// DEV-338: one-year password expiry, the last 5 passwords remembered, and changing the password
// while logged in.

const COOKIE = 'jp_session';
/** The app clock of `app`: the change endpoint dates the new password with it. */
const FIXED_NOW = new Date('2026-12-19T15:00:00.000Z');
const FIXED_EXPIRY = '2027-12-19T15:00:00.000Z';
/** Passwords that meet every rule. P[0] is the oldest. */
const P = [
  'Primeira-1a',
  'Segunda-2b',
  'Terceira-3c',
  'Quarta-4d',
  'Quinta-5e',
  'Sexta-6f',
  'Setima-7g',
];

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;

let ipCounter = 0;
const nextIp = () => `10.3.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
let emailCounter = 0;
const nextEmail = () => `troca-${emailCounter++}@example.org`;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    email: { worker: false },
    now: () => FIXED_NOW,
  });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

const REUSED = {
  error: {
    code: 'password_reused',
    message: 'A nova senha não pode ser igual a nenhuma das suas últimas 5 senhas.',
  },
};

function activeUser(password = P[0]!): Promise<TestUser> {
  return createTestUser(connection.db, { email: nextEmail(), password, fullName: 'Ana Souza' });
}

/** A user who set P[0] by accepting an invite, so P[0] is in their history like in real life. */
async function invitedThenAccepted(): Promise<TestUser> {
  const user = await createTestUser(connection.db, { email: nextEmail(), fullName: 'Bia Lima' });
  const token = await connection.db.transaction((tx) => createUserToken(tx, user.id, 'invite'));
  await acceptInvite(connection.db, {
    token,
    password: P[0]!,
    ip: null,
    userAgent: null,
    previousSessionId: null,
  });
  return user;
}

async function sessionFor(userId: string): Promise<{ token: string; sessionId: string }> {
  const session = await createSession(connection.db, userId, { ip: null, userAgent: null });
  return { token: session.token, sessionId: session.sessionId };
}

function change(
  token: string | null,
  payload: Record<string, unknown>,
  ip = nextIp(),
  target: FastifyInstance = app,
) {
  return target.inject({
    method: 'POST',
    url: '/api/auth/password/change',
    remoteAddress: ip,
    headers: {
      origin: TEST_APP_URL,
      ...(token === null ? {} : { cookie: `${COOKIE}=${token}` }),
    },
    payload,
  });
}

function login(email: string, password: string) {
  return app.inject({
    method: 'POST',
    url: '/api/auth/login',
    remoteAddress: nextIp(),
    headers: { origin: TEST_APP_URL },
    payload: { email, password },
  });
}

async function userRow(userId: string) {
  const [row] = await connection.db.select().from(users).where(eq(users.id, userId));
  if (!row) throw new Error('user not found');
  return row;
}

const historyOf = (userId: string) =>
  connection.db
    .select()
    .from(passwordHistory)
    .where(eq(passwordHistory.userId, userId))
    .orderBy(asc(passwordHistory.id));

const sessionsOf = (userId: string) =>
  connection.db
    .select()
    .from(authSessions)
    .where(eq(authSessions.userId, userId))
    .orderBy(asc(authSessions.createdAt));

const changeAuditsOf = (userId: string) =>
  connection.db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.action, 'user.password_change'), eq(auditLogs.entityId, userId)));

/** Everything a refused change must leave as it was. */
async function snapshot(userId: string) {
  return {
    user: await userRow(userId),
    history: await historyOf(userId),
    sessions: await sessionsOf(userId),
    audits: await changeAuditsOf(userId),
  };
}

/** Changes the password from `from` to each of `to`, in order, through the endpoint. */
async function changeInSteps(token: string, from: string, to: string[]) {
  let current = from;
  for (const next of to) {
    const response = await change(token, { currentPassword: current, newPassword: next });
    expect(response.statusCode).toBe(200);
    current = next;
  }
}

describe('POST /api/auth/password/change', () => {
  it('answers 401 without a session and changes nothing', async () => {
    const user = await activeUser();
    const before = await snapshot(user.id);

    const response = await change(null, { currentPassword: P[0], newPassword: P[1] });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: 'unauthorized' } });
    expect(await snapshot(user.id)).toEqual(before);
  });

  it('sets the new password, dated one year from the app clock, and answers its expiry', async () => {
    const user = await activeUser();
    const { token } = await sessionFor(user.id);

    const response = await change(token, { currentPassword: P[0], newPassword: P[1] });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({ passwordExpiresAt: FIXED_EXPIRY });
    const row = await userRow(user.id);
    expect(row.passwordExpiresAt?.toISOString()).toBe(FIXED_EXPIRY);
    expect(await verifyPassword(row.passwordHash, P[1]!)).toBe(true);
    expect((await login(user.email, P[1]!)).statusCode).toBe(200);
    expect((await login(user.email, P[0]!)).statusCode).toBe(401);
  });

  it('adds the new hash to the history, never the plain password', async () => {
    const user = await activeUser();
    const { token } = await sessionFor(user.id);

    await change(token, { currentPassword: P[0], newPassword: P[1] });

    const history = await historyOf(user.id);
    expect(history).toHaveLength(1);
    expect(history[0]?.passwordHash).toBe((await userRow(user.id)).passwordHash);
    expect(history[0]?.passwordHash).not.toContain(P[1]);
    expect(history[0]?.createdAt.toISOString()).toBe(FIXED_NOW.toISOString());
  });

  it('ends every other session of the user and keeps the current one', async () => {
    const user = await activeUser();
    const current = await sessionFor(user.id);
    const other = await sessionFor(user.id);
    const stranger = await activeUser();
    const strangerSession = await sessionFor(stranger.id);

    await change(current.token, { currentPassword: P[0], newPassword: P[1] });

    const sessions = await sessionsOf(user.id);
    expect(sessions.find((row) => row.id === current.sessionId)?.revokedAt).toBeNull();
    expect(sessions.find((row) => row.id === other.sessionId)?.revokedAt).not.toBeNull();
    const [strangerRow] = await sessionsOf(stranger.id);
    expect(strangerRow?.id).toBe(strangerSession.sessionId);
    expect(strangerRow?.revokedAt).toBeNull();
  });

  it('writes a user.password_change audit entry with no password data', async () => {
    const user = await activeUser();
    const { token } = await sessionFor(user.id);
    const ip = nextIp();

    await change(token, { currentPassword: P[0], newPassword: P[1] }, ip);

    const audits = await changeAuditsOf(user.id);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorUserId: user.id, entity: 'user', ip });
    const stored = JSON.stringify(audits[0]?.changes);
    const hash = (await userRow(user.id)).passwordHash!;
    expect(Object.keys(audits[0]?.changes ?? {})).toEqual(['passwordExpiresAt']);
    for (const secret of [P[0]!, P[1]!, hash, '$argon2', 'passwordHash']) {
      expect(stored).not.toContain(secret);
    }
  });

  it('answers a wrong current password exactly like a wrong login password and changes nothing', async () => {
    const user = await activeUser();
    const { token } = await sessionFor(user.id);
    const before = await snapshot(user.id);

    const response = await change(token, { currentPassword: 'Errada-errada-9', newPassword: P[1] });
    const wrongLogin = await login(user.email, 'Errada-errada-9');

    expect(response.statusCode).toBe(401);
    expect(wrongLogin.statusCode).toBe(401);
    expect(response.json()).toEqual(wrongLogin.json());
    expect(await snapshot(user.id)).toEqual(before);
    // The session that asked is still good: a wrong password is not a logout.
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/auth/me',
          headers: { cookie: `${COOKIE}=${token}` },
        })
      ).statusCode,
    ).toBe(200);
  });

  it.each([
    ['7 characters', 'Aa1!aaa'],
    ['no uppercase letter', 'senha-forte-1'],
    ['no special character', 'SenhaForte123'],
    ['nothing at all', ''],
  ])(
    'refuses a new password with %s with 400 weak_password and changes nothing',
    async (_, weak) => {
      const user = await activeUser();
      const { token } = await sessionFor(user.id);
      const before = await snapshot(user.id);

      const response = await change(token, { currentPassword: P[0], newPassword: weak });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        error: { code: 'weak_password', message: passwordProblem(weak) },
      });
      expect(await snapshot(user.id)).toEqual(before);
    },
  );

  it('refuses a new password equal to the login email with 400 weak_password', async () => {
    const user = await activeUser();
    const { token } = await sessionFor(user.id);
    const sameAsEmail = `${user.email.charAt(0).toUpperCase()}${user.email.slice(1)}1`;
    // The email plus a digit is not the email: only the exact email (any case) is refused.
    const exactEmail = `${user.email.charAt(0).toUpperCase()}${user.email.slice(1)}`;

    expect(
      (await change(token, { currentPassword: P[0], newPassword: sameAsEmail })).statusCode,
    ).toBe(200);
    const response = await change(token, { currentPassword: sameAsEmail, newPassword: exactEmail });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: { code: 'weak_password', message: 'A senha não pode ser igual ao seu e-mail.' },
    });
  });

  it('refuses the current password as the new one with 422 password_reused', async () => {
    // A user from before the history existed: the current hash is checked even with no row.
    const user = await activeUser();
    const { token } = await sessionFor(user.id);
    const before = await snapshot(user.id);

    const response = await change(token, { currentPassword: P[0], newPassword: P[0] });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toEqual(REUSED);
    expect(await snapshot(user.id)).toEqual(before);
  });

  it('refuses the oldest of the last 5 passwords and accepts the 6th most recent', async () => {
    const user = await invitedThenAccepted();
    const { token } = await sessionFor(user.id);
    // P[0] (invite) then P[1]..P[5]: the last 5 are P[1]..P[5], P[0] is the 6th most recent.
    await changeInSteps(token, P[0]!, P.slice(1, 6));

    const oldestKept = await change(token, { currentPassword: P[5], newPassword: P[1] });
    expect(oldestKept.statusCode).toBe(422);
    expect(oldestKept.json()).toEqual(REUSED);

    const sixth = await change(token, { currentPassword: P[5], newPassword: P[0] });
    expect(sixth.statusCode).toBe(200);
  });

  it('keeps at most 5 history rows, the most recent ones', async () => {
    const user = await invitedThenAccepted();
    const { token } = await sessionFor(user.id);

    await changeInSteps(token, P[0]!, P.slice(1, 7));

    const history = await historyOf(user.id);
    expect(history).toHaveLength(5);
    const kept = await Promise.all(
      P.slice(2, 7).map(async (password, index) =>
        verifyPassword(history[index]?.passwordHash, password),
      ),
    );
    expect(kept).toEqual([true, true, true, true, true]);
  });

  it.each([
    ['no current password', { newPassword: P[1] }],
    ['no new password', { currentPassword: P[0] }],
    ['an empty current password', { currentPassword: '', newPassword: P[1] }],
    [
      'a current password over 128 characters',
      { currentPassword: 'a'.repeat(129), newPassword: P[1] },
    ],
  ])('rejects a body with %s with 400 validation_failed', async (_, payload) => {
    const user = await activeUser();
    const { token } = await sessionFor(user.id);

    const response = await change(token, payload);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'validation_failed' } });
  });

  it('allows 10 attempts an hour per user and IP, then answers 429 and changes nothing', async () => {
    const user = await activeUser();
    const { token } = await sessionFor(user.id);
    const ip = nextIp();
    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await change(token, { currentPassword: 'Errada-1!', newPassword: P[1] }, ip);
      expect(response.statusCode).toBe(401);
    }
    const before = await snapshot(user.id);

    const limited = await change(token, { currentPassword: P[0], newPassword: P[1] }, ip);

    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ error: { code: 'rate_limited' } });
    expect(await snapshot(user.id)).toEqual(before);
    // Another user on the same IP has their own count.
    const neighbour = await activeUser();
    const neighbourSession = await sessionFor(neighbour.id);
    const other = await change(
      neighbourSession.token,
      { currentPassword: P[0], newPassword: P[1] },
      ip,
    );
    expect(other.statusCode).toBe(200);
  });

  it('never logs a password or a hash, even at debug level', async () => {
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
    });
    try {
      const user = await activeUser();
      const { token } = await sessionFor(user.id);
      await change(
        token,
        { currentPassword: 'Errada-errada-9', newPassword: P[1] },
        nextIp(),
        loggedApp,
      );
      await change(token, { currentPassword: P[0], newPassword: P[1] }, nextIp(), loggedApp);
      await change(token, { currentPassword: P[1], newPassword: P[1] }, nextIp(), loggedApp);

      const log = lines.join('');
      expect(log).toContain('/api/auth/password/change');
      const hash = (await userRow(user.id)).passwordHash!;
      for (const secret of [P[0]!, P[1]!, 'Errada-errada-9', hash, '$argon2']) {
        expect(log).not.toContain(secret);
      }
    } finally {
      await loggedApp.close();
    }
  });
});

describe('GET /api/auth/me', () => {
  it('includes when the password expires', async () => {
    const user = await activeUser();
    const { token } = await sessionFor(user.id);
    await change(token, { currentPassword: P[0], newPassword: P[1] });

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: `${COOKIE}=${token}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ passwordExpiresAt: FIXED_EXPIRY });
  });

  it('answers null for a password set before expiry dates existed', async () => {
    // Only a user written straight into the table can have a password and no date.
    const user = await activeUser();
    const { token } = await sessionFor(user.id);

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: `${COOKIE}=${token}` },
    });

    expect(response.json()).toMatchObject({ passwordExpiresAt: null });
  });
});

describe('invite acceptance', () => {
  it('dates the first password one year after acceptance and records it as the first history row', async () => {
    const user = await createTestUser(connection.db, { email: nextEmail(), fullName: 'Bia Lima' });
    const token = await connection.db.transaction((tx) =>
      createUserToken(tx, user.id, 'invite', FIXED_NOW),
    );

    await acceptInvite(
      connection.db,
      { token, password: P[0]!, ip: null, userAgent: null, previousSessionId: null },
      FIXED_NOW,
    );

    const row = await userRow(user.id);
    expect(row.passwordExpiresAt?.toISOString()).toBe(FIXED_EXPIRY);
    const history = await historyOf(user.id);
    expect(history).toHaveLength(1);
    expect(history[0]?.passwordHash).toBe(row.passwordHash);
  });
});

describe('password reset', () => {
  const mintReset = (userId: string, now?: Date) =>
    connection.db.transaction((tx) => createUserToken(tx, userId, 'password_reset', now));

  const reset = (token: string, password: string) =>
    app.inject({
      method: 'POST',
      url: '/api/auth/password/reset',
      remoteAddress: nextIp(),
      headers: { origin: TEST_APP_URL },
      payload: { token, password },
    });

  it('dates the new password one year after the reset and adds a history row', async () => {
    const user = await activeUser();
    const token = await mintReset(user.id, FIXED_NOW);

    await resetPassword(connection.db, { token, password: P[1]! }, FIXED_NOW);

    const row = await userRow(user.id);
    expect(row.passwordExpiresAt?.toISOString()).toBe(FIXED_EXPIRY);
    const history = await historyOf(user.id);
    expect(history).toHaveLength(1);
    expect(history[0]?.passwordHash).toBe(row.passwordHash);
  });

  it('refuses the current password with 422 password_reused and keeps the token', async () => {
    const user = await activeUser();
    const token = await mintReset(user.id);
    const before = await userRow(user.id);

    const response = await reset(token, P[0]!);

    expect(response.statusCode).toBe(422);
    expect(response.json()).toEqual(REUSED);
    expect(await userRow(user.id)).toEqual(before);
    const [tokenRow] = await connection.db
      .select()
      .from(userTokens)
      .where(eq(userTokens.userId, user.id));
    expect(tokenRow?.usedAt).toBeNull();
    expect((await reset(token, P[2]!)).statusCode).toBe(204);
  });

  it('refuses the oldest of the last 5 passwords and accepts the 6th most recent', async () => {
    const user = await invitedThenAccepted();
    const { token } = await sessionFor(user.id);
    await changeInSteps(token, P[0]!, P.slice(1, 6));

    const refused = await reset(await mintReset(user.id), P[1]!);
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toEqual(REUSED);

    const accepted = await reset(await mintReset(user.id), P[0]!);
    expect(accepted.statusCode).toBe(204);
  });
});

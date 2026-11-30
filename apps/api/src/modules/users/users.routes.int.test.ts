import type { StoredRole } from '@escolinha/shared';
import { and, asc, count, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser, type TestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  auditLogs,
  authSessions,
  emailOutbox,
  people,
  userRoles,
  users,
  userTokens,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';
import { createUserToken } from '../auth/user-tokens.service.js';
import { deactivateUser, setUserRoles } from './users.service.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const ADMIN_IP = '10.9.0.1';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;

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

const db = () => connection.db;

interface Caller {
  user: TestUser;
  cookie: string;
}

/** An active user with these stored roles and a session cookie. */
async function caller(roles: StoredRole[], fullName = 'Pessoa Logada'): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: nextEmail(roles[0] ?? 'sem-papel'),
    password: PASSWORD,
    fullName,
    roles,
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { user, cookie: session.token };
}

const admin = (fullName?: string) => caller(['admin'], fullName);

const NON_ADMINS: [string, StoredRole[]][] = [
  ['management', ['management']],
  ['coach', ['coach']],
  ['no roles', []],
];

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT';

function call(method: Method, url: string, who: Caller | null, payload?: unknown) {
  return app.inject({
    method,
    url,
    remoteAddress: ADMIN_IP,
    headers: {
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
    },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

const list = (who: Caller | null, query = '') => call('GET', `/api/users${query}`, who);
const invite = (who: Caller | null, body: unknown) => call('POST', '/api/users', who, body);
const patch = (who: Caller | null, id: string, body: unknown) =>
  call('PATCH', `/api/users/${id}`, who, body);
const putRoles = (who: Caller | null, id: string, roles: unknown) =>
  call('PUT', `/api/users/${id}/roles`, who, { roles });
const deactivate = (who: Caller | null, id: string) =>
  call('POST', `/api/users/${id}/deactivate`, who);
const reactivate = (who: Caller | null, id: string) =>
  call('POST', `/api/users/${id}/reactivate`, who);
const resendInvite = (who: Caller | null, id: string) =>
  call('POST', `/api/users/${id}/invite`, who);

function acceptInvite(token: string, password = PASSWORD) {
  return app.inject({
    method: 'POST',
    url: '/api/auth/invite/accept',
    remoteAddress: `10.8.${emailCounter % 250}.${(emailCounter++ % 250) + 1}`,
    headers: { origin: TEST_APP_URL },
    payload: { token, password },
  });
}

function me(cookie: string) {
  return app.inject({
    method: 'GET',
    url: '/api/auth/me',
    headers: { cookie: `${COOKIE}=${cookie}` },
  });
}

async function invitedUser(fullName = 'Convidada Teste', roles: StoredRole[] = []) {
  return createTestUser(db(), { email: nextEmail('convidada'), fullName, roles });
}

async function activeUser(fullName = 'Ativa Teste', roles: StoredRole[] = []) {
  return createTestUser(db(), { email: nextEmail('ativa'), password: PASSWORD, fullName, roles });
}

async function mintInvite(userId: string) {
  return db().transaction((tx) => createUserToken(tx, userId, 'invite'));
}

async function userRow(id: string) {
  const [row] = await db().select().from(users).where(eq(users.id, id));
  return row;
}

async function rolesOf(id: string) {
  const rows = await db()
    .select({ role: userRoles.role, grantedBy: userRoles.grantedBy })
    .from(userRoles)
    .where(eq(userRoles.userId, id))
    .orderBy(asc(userRoles.role));
  return rows;
}

async function outboxTo(email: string) {
  return db()
    .select()
    .from(emailOutbox)
    .where(eq(emailOutbox.toEmail, email))
    .orderBy(asc(emailOutbox.createdAt));
}

async function auditFor(entityId: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.entityId, entityId))
    .orderBy(asc(auditLogs.id));
}

/** Everything a users route can change, for the "database unchanged" checks. */
async function databaseSnapshot() {
  const [peopleCount] = await db().select({ n: count() }).from(people);
  return {
    people: peopleCount?.n,
    users: await db().select().from(users).orderBy(asc(users.id)),
    roles: await db().select().from(userRoles).orderBy(asc(userRoles.userId), asc(userRoles.role)),
    tokens: await db().select().from(userTokens).orderBy(asc(userTokens.id)),
    sessions: await db().select().from(authSessions).orderBy(asc(authSessions.id)),
    outbox: await db().select().from(emailOutbox).orderBy(asc(emailOutbox.id)),
    audit: await db().select().from(auditLogs).orderBy(asc(auditLogs.id)),
    names: await db()
      .select({ id: people.id, fullName: people.fullName })
      .from(people)
      .orderBy(asc(people.id)),
  };
}

/** Leaves exactly these users as the active admins, so a last-admin case can be set up. */
async function onlyTheseActiveAdmins(ids: string[]) {
  const admins = await db()
    .select({ id: userRoles.userId })
    .from(userRoles)
    .where(eq(userRoles.role, 'admin'));
  const others = admins.map((row) => row.id).filter((id) => !ids.includes(id));
  if (others.length > 0) {
    await db().update(users).set({ status: 'inactive' }).where(inArray(users.id, others));
  }
}

async function activeAdminCount() {
  const [row] = await db()
    .select({ n: count() })
    .from(userRoles)
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(and(eq(userRoles.role, 'admin'), eq(users.status, 'active')));
  return row?.n ?? 0;
}

const error = (code: string) => ({ error: { code, message: expect.any(String) as string } });
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

/** Every route with a target user, for the shared denied-access cases. */
const TARGET_ROUTES: [string, (who: Caller | null, id: string) => ReturnType<typeof call>][] = [
  ['PATCH /users/:id', (who, id) => patch(who, id, { fullName: 'Nome Novo' })],
  ['PUT /users/:id/roles', (who, id) => putRoles(who, id, ['coach'])],
  ['POST /users/:id/deactivate', (who, id) => deactivate(who, id)],
  ['POST /users/:id/reactivate', (who, id) => reactivate(who, id)],
  ['POST /users/:id/invite', (who, id) => resendInvite(who, id)],
];

describe('denied access on every /users route', () => {
  const ROUTES: [string, (who: Caller | null, id: string) => ReturnType<typeof call>][] = [
    ['GET /users', (who) => list(who)],
    ['POST /users', (who) => invite(who, { fullName: 'Nova', email: nextEmail(), roles: [] })],
    ...TARGET_ROUTES,
  ];

  it.each(ROUTES)('%s answers 401 without a session and changes nothing', async (_name, send) => {
    const target = await invitedUser();
    const before = await databaseSnapshot();

    const response = await send(null, target.id);

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual(error('unauthorized'));
    expect(await databaseSnapshot()).toEqual(before);
  });

  for (const [label, roles] of NON_ADMINS) {
    it.each(ROUTES)(`%s answers 403 for ${label} and changes nothing`, async (_name, send) => {
      const who = await caller(roles);
      const target = await invitedUser();
      await db().update(users).set({ status: 'inactive' }).where(eq(users.id, target.id));
      const before = await databaseSnapshot();

      const response = await send(who, target.id);

      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual(error('forbidden'));
      expect(await databaseSnapshot()).toEqual(before);
    });
  }

  it.each(TARGET_ROUTES)('%s answers 404 for an unknown id', async (_name, send) => {
    const who = await admin();
    const before = await databaseSnapshot();

    const response = await send(who, UNKNOWN_ID);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual(error('not_found'));
    expect(await databaseSnapshot()).toEqual(before);
  });

  it.each(TARGET_ROUTES)('%s answers 400 for an id that is not a uuid', async (_name, send) => {
    const who = await admin();

    const response = await send(who, 'nao-e-uuid');

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual(error('validation_failed'));
  });

  it('answers 403 to a forged request without the panel Origin', async () => {
    const who = await admin();
    const target = await invitedUser();
    const before = await databaseSnapshot();

    const response = await app.inject({
      method: 'POST',
      url: `/api/users/${target.id}/deactivate`,
      headers: { cookie: `${COOKIE}=${who.cookie}`, origin: 'https://evil.example' },
    });

    expect(response.statusCode).toBe(403);
    expect(await databaseSnapshot()).toEqual(before);
  });
});

describe('GET /api/users', () => {
  const tag = 'Listagem';

  async function seedList() {
    const ana = await createTestUser(db(), {
      email: nextEmail('ana.lista'),
      password: PASSWORD,
      fullName: `${tag} Ana Pereira`,
      roles: ['coach', 'management'],
    });
    const bruno = await createTestUser(db(), {
      email: nextEmail('bruno.lista'),
      fullName: `${tag} Bruno Costa`,
    });
    const carla = await createTestUser(db(), {
      email: nextEmail('carla.lista'),
      password: PASSWORD,
      fullName: `${tag} Carla Dias`,
      status: 'inactive',
      roles: ['coach'],
    });
    return { ana, bruno, carla };
  }

  it('lists users by name with their roles and status, and nothing secret', async () => {
    const who = await admin();
    const { ana, bruno, carla } = await seedList();

    const response = await list(who, `?search=${tag}`);

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = response.json<{
      users: Record<string, unknown>[];
      page: number;
      pageSize: number;
      total: number;
    }>();
    expect(body).toMatchObject({ page: 1, pageSize: 25, total: 3 });
    expect(body.users.map((user) => user.id)).toEqual([ana.id, bruno.id, carla.id]);
    expect(body.users[0]).toEqual({
      id: ana.id,
      personId: ana.personId,
      fullName: ana.fullName,
      email: ana.email,
      status: 'active',
      roles: ['management', 'coach'],
      createdAt: expect.any(String) as string,
      lastLoginAt: null,
    });
    expect(body.users[1]).toMatchObject({ status: 'invited', roles: [] });
    expect(body.users[2]).toMatchObject({ status: 'inactive', roles: ['coach'] });
    expect(response.body).not.toContain('passwordHash');
    expect(response.body).not.toContain('$argon2');
  });

  it('searches by part of the name or the email, ignoring case', async () => {
    const who = await admin();
    const { ana, bruno } = await seedList();

    const byName = await list(who, `?search=${encodeURIComponent('ana PEREIRA')}`);
    const byEmail = await list(who, `?search=${encodeURIComponent(bruno.email.toUpperCase())}`);

    expect(byName.json<{ users: { id: string }[] }>().users.map((user) => user.id)).toContain(
      ana.id,
    );
    expect(byEmail.json<{ users: { id: string }[] }>().users.map((user) => user.id)).toEqual([
      bruno.id,
    ]);
  });

  it('treats % and _ in the search as plain characters', async () => {
    const who = await admin();
    await seedList();

    const response = await list(who, `?search=${encodeURIComponent('%')}`);

    expect(response.json<{ total: number }>().total).toBe(0);
  });

  it('filters by role and by status', async () => {
    const who = await admin();
    const tagged = `?search=${tag}`;
    const { ana, bruno, carla } = await seedList();

    const coaches = await list(who, `${tagged}&role=coach`);
    const invited = await list(who, `${tagged}&status=invited`);
    const activeCoaches = await list(who, `${tagged}&role=coach&status=active`);

    const ids = (response: Awaited<ReturnType<typeof list>>) =>
      response.json<{ users: { id: string }[] }>().users.map((user) => user.id);
    expect(ids(coaches)).toEqual(expect.arrayContaining([ana.id, carla.id]));
    expect(ids(coaches)).not.toContain(bruno.id);
    expect(ids(invited)).toContain(bruno.id);
    expect(ids(invited)).not.toContain(ana.id);
    expect(ids(activeCoaches)).toContain(ana.id);
    expect(ids(activeCoaches)).not.toContain(carla.id);
  });

  it('pages the results', async () => {
    const who = await admin();
    const pageTag = 'Paginada';
    for (const name of ['A', 'B', 'C', 'D', 'E']) {
      await createTestUser(db(), { email: nextEmail('pagina'), fullName: `${pageTag} ${name}` });
    }

    const second = await list(who, `?search=${pageTag}&page=2&pageSize=2`);
    const last = await list(who, `?search=${pageTag}&page=3&pageSize=2`);

    expect(second.json()).toMatchObject({ page: 2, pageSize: 2, total: 5 });
    expect(
      second.json<{ users: { fullName: string }[] }>().users.map((user) => user.fullName),
    ).toEqual([`${pageTag} C`, `${pageTag} D`]);
    expect(last.json<{ users: unknown[] }>().users).toHaveLength(1);
  });

  it.each([
    ['page 0', '?page=0'],
    ['pageSize over 100', '?pageSize=101'],
    ['an unknown role', '?role=athlete'],
    ['an unknown status', '?status=deleted'],
    ['a search over 254 characters', `?search=${'a'.repeat(255)}`],
    ['a null character in the search', '?search=a%00b'],
  ])('answers 400 for %s', async (_label, query) => {
    const who = await admin();

    const response = await list(who, query);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual(error('validation_failed'));
  });
});

describe('POST /api/users (invite)', () => {
  it('creates the person, an invited user with roles, an invite token and the invite email', async () => {
    const who = await admin();
    const email = nextEmail('nova');

    const response = await invite(who, {
      fullName: '  Maria Souza ',
      email: `  ${email.toUpperCase()} `,
      roles: ['coach', 'management'],
    });

    expect(response.statusCode).toBe(201);
    const body = response.json<{ id: string; personId: string }>();
    expect(body).toEqual({
      id: expect.any(String) as string,
      personId: expect.any(String) as string,
      fullName: 'Maria Souza',
      email,
      status: 'invited',
      roles: ['management', 'coach'],
      createdAt: expect.any(String) as string,
      lastLoginAt: null,
    });

    const row = await userRow(body.id);
    expect(row).toMatchObject({ email, status: 'invited', passwordHash: null });
    expect(await rolesOf(body.id)).toEqual([
      { role: 'management', grantedBy: who.user.id },
      { role: 'coach', grantedBy: who.user.id },
    ]);
    const [person] = await db().select().from(people).where(eq(people.id, body.personId));
    expect(person?.fullName).toBe('Maria Souza');

    const outbox = await outboxTo(email);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.template).toBe('invite');
    expect(Object.keys(outbox[0]?.payload as object)).toEqual(['token']);
    const tokens = await db().select().from(userTokens).where(eq(userTokens.userId, body.id));
    expect(tokens).toHaveLength(1);
    expect(tokens[0]?.type).toBe('invite');
  });

  it('writes user.invite and one role.grant per role, with the actor and IP', async () => {
    const who = await admin();
    const email = nextEmail('auditada');

    const response = await invite(who, { fullName: 'Auditada', email, roles: ['coach'] });

    const { id } = response.json<{ id: string }>();
    const audit = await auditFor(id);
    expect(audit.map((row) => row.action)).toEqual(['user.invite', 'role.grant']);
    for (const row of audit) {
      expect(row).toMatchObject({ actorUserId: who.user.id, entity: 'user', ip: ADMIN_IP });
    }
    expect(audit[0]?.changes).toEqual({
      email: { before: null, after: email },
      fullName: { before: null, after: 'Auditada' },
    });
    expect(audit[1]?.changes).toEqual({ role: { before: null, after: 'coach' } });
  });

  it('accepts an invite with no roles', async () => {
    const who = await admin();

    const response = await invite(who, { fullName: 'Sem Papel', email: nextEmail(), roles: [] });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ roles: [] });
  });

  it('sends a token that lets the new user set a password and log in', async () => {
    const who = await admin();
    const email = nextEmail('fluxo');
    await invite(who, { fullName: 'Fluxo Completo', email, roles: ['coach'] });
    const [sent] = await outboxTo(email);

    const accepted = await acceptInvite((sent?.payload as { token: string }).token);

    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({ email, roles: ['coach'] });
  });

  it('answers 409 email_taken for an email that already has a user, in any case', async () => {
    const who = await admin();
    const existing = await activeUser();
    const before = await databaseSnapshot();

    const response = await invite(who, {
      fullName: 'Duplicada',
      email: existing.email.toUpperCase(),
      roles: [],
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual(error('email_taken'));
    expect(await databaseSnapshot()).toEqual(before);
  });

  it('lets only one of two simultaneous invites for the same email through', async () => {
    const who = await admin();
    const email = nextEmail('corrida');

    const responses = await Promise.all([
      invite(who, { fullName: 'Primeira', email, roles: [] }),
      invite(who, { fullName: 'Segunda', email, roles: [] }),
    ]);

    expect(responses.map((response) => response.statusCode).sort()).toEqual([201, 409]);
    expect(responses.find((response) => response.statusCode === 409)?.json()).toEqual(
      error('email_taken'),
    );
    expect(await outboxTo(email)).toHaveLength(1);
  });

  it.each([
    ['no full name', { email: 'a@example.org', roles: [] }],
    ['a blank full name', { fullName: '   ', email: 'a@example.org', roles: [] }],
    [
      'a full name over 200 characters',
      { fullName: 'a'.repeat(201), email: 'a@example.org', roles: [] },
    ],
    [
      'a null character in the full name',
      { fullName: 'No\u0000me', email: 'a@example.org', roles: [] },
    ],
    [
      'a null character in the email',
      { fullName: 'Nome', email: 'a\u0000b@example.org', roles: [] },
    ],
    ['a malformed email', { fullName: 'Nome', email: 'nao-e-email', roles: [] }],
    ['an unknown role', { fullName: 'Nome', email: 'a@example.org', roles: ['athlete'] }],
    ['a repeated role', { fullName: 'Nome', email: 'a@example.org', roles: ['coach', 'coach'] }],
    ['no roles field', { fullName: 'Nome', email: 'a@example.org' }],
  ])('answers 400 for %s and creates nothing', async (_label, body) => {
    const who = await admin();
    const before = await databaseSnapshot();

    const response = await invite(who, body);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual(error('validation_failed'));
    expect(await databaseSnapshot()).toEqual(before);
  });
});

describe('PATCH /api/users/:id', () => {
  it('edits the full name and audits person.update', async () => {
    const who = await admin();
    const target = await activeUser('Nome Antigo');

    const response = await patch(who, target.id, { fullName: '  Nome Novo ' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: target.id, fullName: 'Nome Novo' });
    const [person] = await db().select().from(people).where(eq(people.id, target.personId));
    expect(person?.fullName).toBe('Nome Novo');
    const audit = await auditFor(target.personId);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'person.update',
      entity: 'person',
      actorUserId: who.user.id,
      ip: ADMIN_IP,
      changes: { fullName: { before: 'Nome Antigo', after: 'Nome Novo' } },
    });
  });

  it("corrects an invited user's email, audits user.update and re-sends the invite there", async () => {
    const who = await admin();
    const target = await invitedUser();
    const oldToken = await mintInvite(target.id);
    const corrected = nextEmail('corrigida');

    const response = await patch(who, target.id, { email: corrected.toUpperCase() });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: target.id, email: corrected, status: 'invited' });
    expect((await userRow(target.id))?.email).toBe(corrected);
    const audit = await auditFor(target.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'user.update',
      entity: 'user',
      actorUserId: who.user.id,
      changes: { email: { before: target.email, after: corrected } },
    });
    const sent = await outboxTo(corrected);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.template).toBe('invite');
    expect(await outboxTo(target.email)).toHaveLength(0);

    // The token mailed to the wrong address can no longer activate the account.
    expect((await acceptInvite(oldToken)).json()).toEqual(error('invalid_token'));
    const fresh = (sent[0]?.payload as { token: string }).token;
    expect((await acceptInvite(fresh)).statusCode).toBe(200);
  });

  it('changes nothing and audits nothing when the values are the same', async () => {
    const who = await admin();
    const target = await invitedUser('Mesmo Nome');
    const before = await databaseSnapshot();

    const response = await patch(who, target.id, { fullName: 'Mesmo Nome', email: target.email });

    expect(response.statusCode).toBe(200);
    expect(await databaseSnapshot()).toEqual(before);
  });

  it.each(['active', 'inactive'] as const)(
    'answers 409 email_not_editable for a user who is %s, and changes nothing',
    async (status) => {
      const who = await admin();
      const target = await createTestUser(db(), {
        email: nextEmail('fixa'),
        password: PASSWORD,
        status,
      });
      const before = await databaseSnapshot();

      const response = await patch(who, target.id, { fullName: 'Outro', email: nextEmail() });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual(error('email_not_editable'));
      expect(await databaseSnapshot()).toEqual(before);
    },
  );

  it('answers 409 email_taken when the new email belongs to another user', async () => {
    const who = await admin();
    const target = await invitedUser();
    const other = await activeUser();
    const before = await databaseSnapshot();

    const response = await patch(who, target.id, { email: other.email });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual(error('email_taken'));
    expect(await databaseSnapshot()).toEqual(before);
  });

  it.each([
    ['an empty body', {}],
    ['a blank name', { fullName: ' ' }],
    ['a null character in the name', { fullName: 'No\u0000me' }],
    ['a null character in the email', { email: 'a\u0000b@example.org' }],
    ['a malformed email', { email: 'nao-e-email' }],
    ['an unknown field', { status: 'active' }],
  ])('answers 400 for %s and changes nothing', async (_label, body) => {
    const who = await admin();
    const target = await invitedUser();
    const before = await databaseSnapshot();

    const response = await patch(who, target.id, body);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual(error('validation_failed'));
    expect(await databaseSnapshot()).toEqual(before);
  });
});

describe('PUT /api/users/:id/roles', () => {
  it('replaces the stored roles and audits each grant and revoke', async () => {
    const who = await admin();
    const target = await activeUser('Papeis', ['coach']);

    const response = await putRoles(who, target.id, ['management', 'admin']);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: target.id, roles: ['admin', 'management'] });
    expect(await rolesOf(target.id)).toEqual([
      { role: 'admin', grantedBy: who.user.id },
      { role: 'management', grantedBy: who.user.id },
    ]);
    const audit = await auditFor(target.id);
    expect(audit.map((row) => [row.action, row.changes])).toEqual([
      ['role.grant', { role: { before: null, after: 'admin' } }],
      ['role.grant', { role: { before: null, after: 'management' } }],
      ['role.revoke', { role: { before: 'coach', after: null } }],
    ]);
    for (const row of audit) expect(row).toMatchObject({ actorUserId: who.user.id, ip: ADMIN_IP });
  });

  it('keeps unchanged roles as they were and audits nothing for them', async () => {
    const who = await admin();
    const target = await activeUser('Mantem', ['coach']);
    const before = await rolesOf(target.id);

    const response = await putRoles(who, target.id, ['coach']);

    expect(response.statusCode).toBe(200);
    expect(await rolesOf(target.id)).toEqual(before);
    expect(await auditFor(target.id)).toHaveLength(0);
  });

  it('removes every role with an empty list', async () => {
    const who = await admin();
    const target = await activeUser('Sem Papeis', ['coach', 'management']);

    const response = await putRoles(who, target.id, []);

    expect(response.statusCode).toBe(200);
    expect(await rolesOf(target.id)).toEqual([]);
  });

  it("takes effect on the target's next request", async () => {
    const who = await admin();
    const target = await caller(['coach']);

    await putRoles(who, target.user.id, ['management']);

    expect((await me(target.cookie)).json()).toMatchObject({ roles: ['management'] });
  });

  it('lets an admin remove admin from another admin', async () => {
    const who = await admin();
    const other = await activeUser('Outra Admin', ['admin']);

    const response = await putRoles(who, other.id, ['coach']);

    expect(response.statusCode).toBe(200);
    expect(await rolesOf(other.id)).toEqual([{ role: 'coach', grantedBy: who.user.id }]);
  });

  it('answers 409 cannot_remove_own_admin and changes nothing (M3-D13)', async () => {
    const who = await admin();
    await activeUser('Segunda Admin', ['admin']);
    const before = await databaseSnapshot();

    const response = await putRoles(who, who.user.id, ['management']);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual(error('cannot_remove_own_admin'));
    expect(await databaseSnapshot()).toEqual(before);
  });

  it('lets an admin change their own other roles while keeping admin', async () => {
    const who = await admin();

    const response = await putRoles(who, who.user.id, ['admin', 'coach']);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ roles: ['admin', 'coach'] });
  });

  it.each([
    ['an unknown role', ['athlete']],
    ['a repeated role', ['coach', 'coach']],
    ['not a list', 'coach'],
  ])('answers 400 for %s', async (_label, roles) => {
    const who = await admin();
    const target = await activeUser();
    const before = await databaseSnapshot();

    const response = await putRoles(who, target.id, roles);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual(error('validation_failed'));
    expect(await databaseSnapshot()).toEqual(before);
  });
});

describe('POST /api/users/:id/deactivate', () => {
  it('marks the user inactive, ends all their sessions and audits user.deactivate', async () => {
    const who = await admin();
    const target = await caller(['coach']);
    const second = await createSession(db(), target.user.id, { ip: null, userAgent: null });

    const response = await deactivate(who, target.user.id);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: target.user.id, status: 'inactive' });
    expect((await userRow(target.user.id))?.status).toBe('inactive');
    const sessions = await db()
      .select()
      .from(authSessions)
      .where(eq(authSessions.userId, target.user.id));
    expect(sessions.every((session) => session.revokedAt !== null)).toBe(true);
    expect((await me(target.cookie)).statusCode).toBe(401);
    expect((await me(second.token)).statusCode).toBe(401);
    const audit = await auditFor(target.user.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'user.deactivate',
      entity: 'user',
      actorUserId: who.user.id,
      ip: ADMIN_IP,
      changes: { status: { before: 'active', after: 'inactive' } },
    });
  });

  it("does not touch other users' sessions", async () => {
    const who = await admin();
    const target = await caller(['coach']);
    const bystander = await caller(['coach']);

    await deactivate(who, target.user.id);

    expect((await me(bystander.cookie)).statusCode).toBe(200);
    expect((await me(who.cookie)).statusCode).toBe(200);
  });

  it("ends an invited user's pending invite, even after reactivation", async () => {
    const who = await admin();
    const target = await invitedUser();
    const token = await mintInvite(target.id);

    await deactivate(who, target.id);
    await reactivate(who, target.id);

    expect((await userRow(target.id))?.status).toBe('invited');
    expect((await acceptInvite(token)).json()).toEqual(error('invalid_token'));
  });

  it('answers 200 and audits nothing for a user already inactive', async () => {
    const who = await admin();
    const target = await createTestUser(db(), {
      email: nextEmail(),
      password: PASSWORD,
      status: 'inactive',
    });

    const response = await deactivate(who, target.id);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'inactive' });
    expect(await auditFor(target.id)).toHaveLength(0);
  });

  it('answers 409 cannot_deactivate_self and changes nothing (M3-D13)', async () => {
    const who = await admin();
    await activeUser('Outra Admin', ['admin']);
    const before = await databaseSnapshot();

    const response = await deactivate(who, who.user.id);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual(error('cannot_deactivate_self'));
    expect(await databaseSnapshot()).toEqual(before);
    expect((await me(who.cookie)).statusCode).toBe(200);
  });

  it('lets an admin deactivate another admin', async () => {
    const who = await admin();
    const other = await caller(['admin']);

    const response = await deactivate(who, other.user.id);

    expect(response.statusCode).toBe(200);
    expect((await me(other.cookie)).statusCode).toBe(401);
  });
});

describe('POST /api/users/:id/reactivate', () => {
  it('makes a user with a password active again and audits user.reactivate', async () => {
    const who = await admin();
    const target = await createTestUser(db(), {
      email: nextEmail('volta'),
      password: PASSWORD,
      status: 'inactive',
    });

    const response = await reactivate(who, target.id);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: target.id, status: 'active' });
    const audit = await auditFor(target.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'user.reactivate',
      actorUserId: who.user.id,
      changes: { status: { before: 'inactive', after: 'active' } },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: '10.9.9.9',
      headers: { origin: TEST_APP_URL },
      payload: { email: target.email, password: PASSWORD },
    });
    expect(login.statusCode).toBe(200);
  });

  it('puts a user who never set a password back to invited', async () => {
    const who = await admin();
    const target = await createTestUser(db(), { email: nextEmail(), status: 'inactive' });

    const response = await reactivate(who, target.id);

    expect(response.json()).toMatchObject({ status: 'invited' });
    expect((await auditFor(target.id))[0]?.changes).toEqual({
      status: { before: 'inactive', after: 'invited' },
    });
  });

  it.each(['active', 'invited'] as const)(
    'answers 200 and changes nothing for a user who is %s',
    async (status) => {
      const who = await admin();
      const target = status === 'active' ? await activeUser() : await invitedUser();
      const before = await databaseSnapshot();

      const response = await reactivate(who, target.id);

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ status });
      expect(await databaseSnapshot()).toEqual(before);
    },
  );
});

describe('POST /api/users/:id/invite (resend)', () => {
  it('sends a fresh invite, ends the previous one and audits user.invite', async () => {
    const who = await admin();
    const target = await invitedUser();
    const oldToken = await mintInvite(target.id);

    const response = await resendInvite(who, target.id);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    const sent = await outboxTo(target.email);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.template).toBe('invite');
    expect((await acceptInvite(oldToken)).json()).toEqual(error('invalid_token'));
    expect((await acceptInvite((sent[0]?.payload as { token: string }).token)).statusCode).toBe(
      200,
    );
    const audit = await auditFor(target.id);
    expect(audit[0]).toMatchObject({ action: 'user.invite', actorUserId: who.user.id });
  });

  it.each(['active', 'inactive'] as const)(
    'answers 409 not_invited for a user who is %s and sends nothing',
    async (status) => {
      const who = await admin();
      const target = await createTestUser(db(), {
        email: nextEmail(),
        password: PASSWORD,
        status,
      });
      const before = await databaseSnapshot();

      const response = await resendInvite(who, target.id);

      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual(error('not_invited'));
      expect(await databaseSnapshot()).toEqual(before);
    },
  );
});

describe('the last active admin keeps admin (M3-D13)', () => {
  /** An actor as loaded at the start of a request, before a concurrent change landed. */
  const actorOf = (user: TestUser, roles: StoredRole[] = ['admin']) => ({
    userId: user.id,
    personId: user.personId,
    roles,
    derived: { athleteIds: [], guardianOfAthleteIds: [] },
  });
  const meta = { ip: ADMIN_IP };

  it('refuses to remove admin from the last active admin, even for a stale admin actor', async () => {
    const last = await activeUser('Ultima Admin', ['admin']);
    const stale = await activeUser('Ex Admin', ['coach']);
    await onlyTheseActiveAdmins([last.id]);

    await expect(
      setUserRoles(db(), actorOf(stale), last.id, ['coach'], meta),
    ).rejects.toMatchObject({ statusCode: 409, code: 'last_admin' });
    expect(await activeAdminCount()).toBe(1);
  });

  it('refuses to deactivate the last active admin, even for a stale admin actor', async () => {
    const last = await activeUser('Ultima Admin', ['admin']);
    const stale = await activeUser('Ex Admin', ['coach']);
    await onlyTheseActiveAdmins([last.id]);

    await expect(deactivateUser(db(), actorOf(stale), last.id, meta)).rejects.toMatchObject({
      statusCode: 409,
      code: 'last_admin',
    });
    expect((await userRow(last.id))?.status).toBe('active');
  });

  it.each([
    ['remove admin from each other', 'roles', 'roles'],
    ['deactivate each other', 'deactivate', 'deactivate'],
    ['one removes admin while the other deactivates', 'roles', 'deactivate'],
  ] as const)(
    'keeps one active admin when the only two admins %s at the same time',
    async (_label, firstKind, secondKind) => {
      for (let round = 0; round < 5; round += 1) {
        const a = await activeUser('Admin A', ['admin']);
        const b = await activeUser('Admin B', ['admin']);
        await onlyTheseActiveAdmins([a.id, b.id]);
        const act = (kind: 'roles' | 'deactivate', actor: TestUser, target: TestUser) =>
          kind === 'roles'
            ? setUserRoles(db(), actorOf(actor), target.id, ['coach'], meta)
            : deactivateUser(db(), actorOf(actor), target.id, meta);

        const results = await Promise.allSettled([act(firstKind, a, b), act(secondKind, b, a)]);

        expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
        const rejected = results.find((result) => result.status === 'rejected');
        expect(rejected?.reason).toMatchObject({ statusCode: 409, code: 'last_admin' });
        expect(await activeAdminCount()).toBe(1);
      }
    },
  );

  it('keeps one active admin when two admins race over HTTP', async () => {
    const a = await caller(['admin']);
    const b = await caller(['admin']);
    await onlyTheseActiveAdmins([a.user.id, b.user.id]);

    const responses = await Promise.all([
      putRoles(a, b.user.id, ['coach']),
      deactivate(b, a.user.id),
    ]);

    expect(responses.filter((response) => response.statusCode === 200)).toHaveLength(1);
    const loser = responses.find((response) => response.statusCode !== 200);
    // 409 when both read their session first, 403 when one session already lost admin or ended.
    expect([401, 403, 409]).toContain(loser?.statusCode);
    expect(await activeAdminCount()).toBe(1);
  });

  it('still lets the admin remove admin from an invited or inactive admin', async () => {
    const who = await admin();
    await onlyTheseActiveAdmins([who.user.id]);
    const invited = await invitedUser('Convidada Admin', ['admin']);

    const response = await putRoles(who, invited.id, []);

    expect(response.statusCode).toBe(200);
    expect(await activeAdminCount()).toBe(1);
    expect(await rolesOf(invited.id)).toEqual([]);
  });
});

describe('PUT /api/users/:id/roles needs users.setRoles even when nothing changes', () => {
  // No grant and no revoke means the per-role checks never run, so only the route-level
  // `users.setRoles` check can refuse these.
  const SAME_ROLES: [string, StoredRole[]][] = [
    ['the same roles', ['coach', 'management']],
    ['an empty list for a user with no roles', []],
  ];

  for (const [callerLabel, callerRoles] of NON_ADMINS) {
    it.each(SAME_ROLES)(
      `answers 403 for ${callerLabel} sending %s and changes nothing`,
      async (_label, targetRoles) => {
        const who = await caller(callerRoles);
        const target = await activeUser('Alvo Sem Mudanca', targetRoles);
        const before = await databaseSnapshot();

        const response = await putRoles(who, target.id, targetRoles);

        expect(response.statusCode).toBe(403);
        expect(response.json()).toEqual(error('forbidden'));
        expect(await databaseSnapshot()).toEqual(before);
        expect(await auditFor(target.id)).toHaveLength(0);
      },
    );
  }
});

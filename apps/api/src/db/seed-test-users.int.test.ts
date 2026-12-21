import { isMinorOn, localDay, passwordExpiresAt, type StoredRole } from '@escolinha/shared';
import { asc, count, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../test/helpers/test-database.js';
import { createTestUser } from '../../test/helpers/test-users.js';
import { buildApp } from '../app.js';
import { verifyPassword } from '../modules/auth/password.js';
import { createDb, type DbConnection } from './client.js';
import {
  athleteGuardians,
  athletes,
  auditLogs,
  coaches,
  emailOutbox,
  passwordHistory,
  people,
  userRoles,
  users,
  userTokens,
} from './schema/index.js';
import {
  runTestUsersSeed,
  TEST_USER_SPECS,
  TEST_USERS_PASSWORD,
  TestUsersSeedError,
} from './seed-test-users.js';

// DEV-349: ten staging-only test users, one per profile, all with the same weak password.

const NOW = new Date('2026-12-21T15:00:00.000Z');
const TODAY = localDay(NOW);
const COOKIE = 'jp_session';
const emailOf = (number: number) => `teste${number}@teste.com`;
const ALL_EMAILS = TEST_USER_SPECS.map((spec) => spec.email);

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let outsider: Awaited<ReturnType<typeof createTestUser>>;
const db = () => connection.db;

/** Everything a run prints, so a test can prove no secret is in it. */
const printed: string[] = [];
const seed = (appEnv: string | undefined) =>
  runTestUsersSeed(database.url, { appEnv, now: () => NOW, log: (line) => printed.push(line) });

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    email: { worker: false },
    now: () => NOW,
  });
  await app.ready();
  // A user the seed has nothing to do with: it must come out of every run unchanged.
  outsider = await createTestUser(db(), {
    email: 'ana@example.org',
    password: 'Outra-senha-9',
    roles: ['management'],
  });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

async function tableCounts() {
  const total = async (query: Promise<{ n: number }[]>) => (await query)[0]?.n;
  return {
    users: await total(db().select({ n: count() }).from(users)),
    people: await total(db().select({ n: count() }).from(people)),
    audit: await total(db().select({ n: count() }).from(auditLogs)),
    athletes: await total(db().select({ n: count() }).from(athletes)),
    outbox: await total(db().select({ n: count() }).from(emailOutbox)),
    tokens: await total(db().select({ n: count() }).from(userTokens)),
  };
}

async function testUserRows() {
  return db()
    .select({ id: users.id, email: users.email, personId: users.personId })
    .from(users)
    .where(inArray(users.email, ALL_EMAILS))
    .orderBy(asc(users.email));
}

interface Me {
  derivedRoles: string[];
  actingFor: { fullName: string; relation: string }[];
}

let ipCounter = 0;
const nextIp = () => `10.7.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;

function call(method: 'GET' | 'POST', url: string, cookie: string | null, payload?: object) {
  return app.inject({
    method,
    url,
    remoteAddress: nextIp(),
    headers: {
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
      ...(cookie === null ? {} : { cookie: `${COOKIE}=${cookie}` }),
    },
    ...(payload === undefined ? {} : { payload }),
  });
}

/** Logs in through the API with the fixed password and returns the session cookie value. */
async function loginAs(number: number): Promise<string> {
  const response = await call('POST', '/api/auth/login', null, {
    email: emailOf(number),
    password: TEST_USERS_PASSWORD,
  });
  expect(response.statusCode).toBe(200);
  const cookie = response.cookies.find((candidate) => candidate.name === COOKIE)?.value;
  if (!cookie) throw new Error(`no session cookie for user ${number}`);
  return cookie;
}

describe('the guard', () => {
  it.each([
    ['production', 'production'],
    ['development', 'development'],
    ['test', 'test'],
    ['unset', undefined],
    ['empty', ''],
  ])('refuses APP_ENV %s and writes nothing', async (_label, appEnv) => {
    const before = await tableCounts();

    await expect(seed(appEnv)).rejects.toBeInstanceOf(TestUsersSeedError);

    expect(await tableCounts()).toEqual(before);
    expect(await testUserRows()).toEqual([]);
  });
});

describe('a first run on staging', () => {
  let result: Awaited<ReturnType<typeof seed>>;

  beforeAll(async () => {
    result = await seed('staging');
  });

  it('creates the ten users, all active', async () => {
    expect(result).toEqual({ created: 10, kept: 0 });
    const rows = await db()
      .select({ email: users.email, status: users.status })
      .from(users)
      .where(inArray(users.email, ALL_EMAILS))
      .orderBy(asc(users.email));
    expect(rows).toHaveLength(10);
    expect(new Set(rows.map((row) => row.status))).toEqual(new Set(['active']));
  });

  it('gives each user the stored roles of the table', async () => {
    const expected: Record<number, StoredRole[]> = {
      1: ['admin'],
      2: ['management'],
      3: ['coach', 'management'],
      4: ['coach'],
      5: [],
      6: [],
      7: [],
      8: [],
      9: [],
      10: [],
    };
    const rows = await db()
      .select({ email: users.email, role: userRoles.role })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .where(inArray(users.email, ALL_EMAILS));
    for (const [number, roles] of Object.entries(expected)) {
      const mine = rows.filter((row) => row.email === emailOf(Number(number)));
      expect(mine.map((row) => row.role).sort()).toEqual(roles);
    }
  });

  it('creates the coach profile for users 3 and 4 only', async () => {
    const rows = await db()
      .select({ email: users.email })
      .from(coaches)
      .innerJoin(users, eq(users.id, coaches.userId))
      .where(inArray(users.email, ALL_EMAILS))
      .orderBy(asc(users.email));
    expect(rows.map((row) => row.email)).toEqual([emailOf(3), emailOf(4)]);
  });

  it('makes users 5 to 9 athletes with the right minor flag and none of the others', async () => {
    const rows = await db()
      .select({
        email: users.email,
        birthDate: people.birthDate,
        status: athletes.status,
        enrolledAt: athletes.enrolledAt,
        registrationNumber: athletes.registrationNumber,
      })
      .from(athletes)
      .innerJoin(people, eq(people.id, athletes.personId))
      .innerJoin(users, eq(users.personId, people.id))
      .where(inArray(users.email, ALL_EMAILS))
      .orderBy(asc(users.email));
    expect(rows.map((row) => row.email)).toEqual([5, 6, 7, 8, 9].map(emailOf));
    for (const row of rows) {
      expect(row.status).toBe('active');
      expect(row.enrolledAt).toBe(TODAY);
    }
    const minors = rows.filter((row) => isMinorOn(row.birthDate!, TODAY)).map((row) => row.email);
    expect(minors).toEqual([5, 6, 7].map(emailOf));
    expect(new Set(rows.map((row) => row.registrationNumber)).size).toBe(5);
  });

  it('links guardian 10 to athletes 5 and 6 and athlete 9 to athlete 7, nobody else', async () => {
    const athleteUser = db()
      .$with('athlete_user')
      .as(
        db()
          .select({ athleteId: athletes.id, email: users.email })
          .from(athletes)
          .innerJoin(users, eq(users.personId, athletes.personId)),
      );
    const athleteEmails = await db()
      .with(athleteUser)
      .select({ athleteId: athleteUser.athleteId, email: athleteUser.email })
      .from(athleteUser);
    const emailOfAthlete = new Map(athleteEmails.map((row) => [row.athleteId, row.email]));
    const guardianUsers = await testUserRows();
    const emailOfPerson = new Map(guardianUsers.map((row) => [row.personId, row.email]));

    const links = await db().select().from(athleteGuardians);
    const pairs = links
      .map((link) => [
        emailOfPerson.get(link.guardianPersonId),
        emailOfAthlete.get(link.athleteId),
        link.isPrimary,
      ])
      .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    expect(pairs).toEqual([
      [emailOf(10), emailOf(5), true],
      [emailOf(10), emailOf(6), true],
      [emailOf(9), emailOf(7), true],
    ]);
  });

  it('stores an argon2id hash of the password, valid for a year, with a history row', async () => {
    const rows = await db().select().from(users).where(inArray(users.email, ALL_EMAILS));
    expect(rows).toHaveLength(10);
    for (const row of rows) {
      expect(row.passwordHash).toMatch(/^\$argon2id\$/);
      expect(await verifyPassword(row.passwordHash, TEST_USERS_PASSWORD)).toBe(true);
      expect(row.passwordExpiresAt).toEqual(passwordExpiresAt(NOW));
      const history = await db()
        .select()
        .from(passwordHistory)
        .where(eq(passwordHistory.userId, row.id));
      expect(history).toHaveLength(1);
      expect(history[0]?.passwordHash).toBe(row.passwordHash);
    }
  });

  it('queues no email and creates no invite token', async () => {
    const mails = await db().select().from(emailOutbox);
    const tokens = await db().select().from(userTokens);
    expect(mails).toEqual([]);
    expect(tokens).toEqual([]);
  });

  it('writes one user.invite entry per user with no actor', async () => {
    const created = await testUserRows();
    const entries = await db()
      .select()
      .from(auditLogs)
      .where(
        inArray(
          auditLogs.entityId,
          created.map((row) => row.id),
        ),
      );
    const invites = entries.filter((entry) => entry.action === 'user.invite');
    expect(invites).toHaveLength(10);
    expect(new Set(invites.map((entry) => entry.entityId)).size).toBe(10);
    for (const entry of invites) expect(entry.actorUserId).toBeNull();
  });

  it('prints and stores no password, hash or token', async () => {
    const audit = JSON.stringify(await db().select().from(auditLogs));
    const everything = `${printed.join('\n')}\n${audit}`;
    expect(everything).not.toContain(TEST_USERS_PASSWORD);
    expect(everything).not.toContain('argon2');
    expect(printed.length).toBeGreaterThan(0);
  });

  it('leaves other users untouched', async () => {
    const [row] = await db().select().from(users).where(eq(users.id, outsider.id));
    expect(row?.email).toBe('ana@example.org');
    expect(await verifyPassword(row?.passwordHash, 'Outra-senha-9')).toBe(true);
  });

  it.each(TEST_USER_SPECS.map((spec) => [spec.number, spec.fullName] as const))(
    'lets user %i (%s) log in through the API with the fixed password',
    async (number) => {
      const response = await call('POST', '/api/auth/login', null, {
        email: emailOf(number),
        password: TEST_USERS_PASSWORD,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ email: emailOf(number), passwordExpired: false });
    },
  );

  describe('permissions', () => {
    it('lets the admin open the users list', async () => {
      const response = await call('GET', '/api/users', await loginAs(1));
      expect(response.statusCode).toBe(200);
      expect(response.json<{ users: unknown[] }>().users.length).toBeGreaterThanOrEqual(11);
    });

    it('keeps the coach out of every admin page', async () => {
      const cookie = await loginAs(4);
      expect((await call('GET', '/api/users', cookie)).statusCode).toBe(403);
      expect((await call('GET', '/api/audit-logs', cookie)).statusCode).toBe(403);
    });

    it('shows guardian 10 only athletes 5 and 6', async () => {
      const cookie = await loginAs(10);
      const me = (await call('GET', '/api/auth/me', cookie)).json<Me>();
      expect(me.derivedRoles).toEqual(['guardian']);
      expect(me.actingFor.map((row) => row.fullName).sort()).toEqual(
        [5, 6].map((number) => TEST_USER_SPECS[number - 1]!.fullName).sort(),
      );
      const ids = await athleteIdsByNumber();
      expect((await call('GET', `/api/athletes/${ids[5]}`, cookie)).statusCode).toBe(200);
      expect((await call('GET', `/api/athletes/${ids[6]}`, cookie)).statusCode).toBe(200);
      for (const number of [7, 8, 9]) {
        expect((await call('GET', `/api/athletes/${ids[number]}`, cookie)).statusCode).toBe(404);
      }
      expect((await call('GET', '/api/athletes', cookie)).statusCode).toBe(403);
    });

    it('shows athlete 9 themself and athlete 7, and nobody else', async () => {
      const cookie = await loginAs(9);
      const me = (await call('GET', '/api/auth/me', cookie)).json<Me>();
      expect(me.derivedRoles.sort()).toEqual(['athlete', 'guardian']);
      expect(me.actingFor).toEqual([
        expect.objectContaining({ relation: 'self', fullName: TEST_USER_SPECS[8]!.fullName }),
        expect.objectContaining({ relation: 'guardian', fullName: TEST_USER_SPECS[6]!.fullName }),
      ]);
      const ids = await athleteIdsByNumber();
      expect((await call('GET', `/api/athletes/${ids[9]}`, cookie)).statusCode).toBe(200);
      expect((await call('GET', `/api/athletes/${ids[7]}`, cookie)).statusCode).toBe(200);
      for (const number of [5, 6, 8]) {
        expect((await call('GET', `/api/athletes/${ids[number]}`, cookie)).statusCode).toBe(404);
      }
    });
  });
});

async function athleteIdsByNumber(): Promise<Record<number, string>> {
  const rows = await db()
    .select({ id: athletes.id, email: users.email })
    .from(athletes)
    .innerJoin(users, eq(users.personId, athletes.personId))
    .where(inArray(users.email, ALL_EMAILS));
  return Object.fromEntries(rows.map((row) => [Number(/teste(\d+)@/.exec(row.email)![1]), row.id]));
}

describe('a second run on staging', () => {
  it('is a no-op: ids, rows and audit entries stay as they were', async () => {
    await seed('staging');
    const idsBefore = await testUserRows();
    const countsBefore = await tableCounts();
    const guardianLinksBefore = (await db().select({ n: count() }).from(athleteGuardians))[0]?.n;
    const hashesBefore = (
      await db()
        .select({ hash: users.passwordHash })
        .from(users)
        .where(inArray(users.email, ALL_EMAILS))
    ).map((row) => row.hash);
    const outsiderBefore = (
      await db().select().from(users).where(eq(users.email, 'ana@example.org'))
    )[0];

    const result = await seed('staging');

    expect(result).toEqual({ created: 0, kept: 10 });
    expect(await testUserRows()).toEqual(idsBefore);
    expect(await tableCounts()).toEqual(countsBefore);
    expect((await db().select({ n: count() }).from(athleteGuardians))[0]?.n).toBe(
      guardianLinksBefore,
    );
    expect(
      (
        await db()
          .select({ hash: users.passwordHash })
          .from(users)
          .where(inArray(users.email, ALL_EMAILS))
      ).map((row) => row.hash),
    ).toEqual(hashesBefore);
    expect((await db().select().from(users).where(eq(users.email, 'ana@example.org')))[0]).toEqual(
      outsiderBefore,
    );
  });
});

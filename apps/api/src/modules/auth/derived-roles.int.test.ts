import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser, type TestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { athleteGuardians, athletes, people } from '../../db/schema/index.js';
import { createSession } from './auth.service.js';

const PASSWORD = 'senha-muito-segura';
const COOKIE = 'jp_session';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;

let counter = 0;
const nextEmail = () => `familia-${counter++}@example.org`;
const nextRegistration = () => 1000 + counter++;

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

async function activeUser(fullName: string): Promise<TestUser> {
  return createTestUser(connection.db, { email: nextEmail(), password: PASSWORD, fullName });
}

/** An athlete record for an existing person (the user's own, or a new child's). */
async function athleteFor(
  personId: string,
  status: 'active' | 'on_leave' | 'inactive' = 'active',
): Promise<string> {
  const [row] = await connection.db
    .insert(athletes)
    .values({ personId, registrationNumber: nextRegistration(), enrolledAt: '2026-02-01', status })
    .returning({ id: athletes.id });
  if (!row) throw new Error('athlete insert returned nothing');
  return row.id;
}

/** A child with no login: a person and their athlete record. */
async function childAthlete(fullName: string, status?: 'active' | 'inactive'): Promise<string> {
  const [person] = await connection.db
    .insert(people)
    .values({ fullName })
    .returning({ id: people.id });
  if (!person) throw new Error('person insert returned nothing');
  return athleteFor(person.id, status);
}

async function linkGuardian(athleteId: string, guardianPersonId: string, isPrimary = false) {
  await connection.db
    .insert(athleteGuardians)
    .values({ athleteId, guardianPersonId, relationship: 'mother', isPrimary });
}

async function me(user: TestUser) {
  const { token } = await createSession(connection.db, user.id, {
    ip: '10.210.0.1',
    userAgent: 'Vitest/1.0',
  });
  return app.inject({
    method: 'GET',
    url: '/api/auth/me',
    headers: { cookie: `${COOKIE}=${token}` },
  });
}

describe('GET /api/auth/me with derived roles (M4-D6)', () => {
  it('returns both derived roles and three actingFor rows, self first, then by name', async () => {
    const maria = await activeUser('Maria Atleta');
    const selfId = await athleteFor(maria.personId);
    const zecaId = await childAthlete('Zeca Filho');
    const alvaroId = await childAthlete('Álvaro Filho');
    await linkGuardian(zecaId, maria.personId, true);
    await linkGuardian(alvaroId, maria.personId, true);

    const response = await me(maria);

    expect(response.statusCode).toBe(200);
    const body = response.json<Record<string, unknown>>();
    expect(body.derivedRoles).toEqual(['athlete', 'guardian']);
    // pt-BR order: "Álvaro" before "Zeca", although "Á" sorts after "Z" by code unit.
    expect(body.actingFor).toEqual([
      { athleteId: selfId, fullName: 'Maria Atleta', relation: 'self' },
      { athleteId: alvaroId, fullName: 'Álvaro Filho', relation: 'guardian' },
      { athleteId: zecaId, fullName: 'Zeca Filho', relation: 'guardian' },
    ]);
    expect(body.derived).toEqual({
      athleteIds: [selfId],
      guardianOfAthleteIds: expect.arrayContaining([zecaId, alvaroId]) as string[],
    });
    expect((body.derived as { guardianOfAthleteIds: string[] }).guardianOfAthleteIds).toHaveLength(
      2,
    );
  });

  it('gives a user with no athlete record and no guardian links empty lists', async () => {
    const user = await activeUser('Pessoa Sem Vínculo');

    const response = await me(user);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      id: user.id,
      personId: user.personId,
      fullName: 'Pessoa Sem Vínculo',
      email: user.email,
      roles: [],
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

  it('keeps inactive athletes in the derived lists: the matrix decides, not the loader', async () => {
    const guardian = await activeUser('Rita Responsável');
    const inactiveChild = await childAthlete('Bia Inativa', 'inactive');
    await linkGuardian(inactiveChild, guardian.personId);

    const body = (await me(guardian)).json<Record<string, unknown>>();

    expect(body.derivedRoles).toEqual(['guardian']);
    expect(body.actingFor).toEqual([
      { athleteId: inactiveChild, fullName: 'Bia Inativa', relation: 'guardian' },
    ]);
  });

  it("never lists another person's athlete record or guardian links", async () => {
    const parent = await activeUser('Paulo Pai');
    const stranger = await activeUser('Sara Estranha');
    const child = await childAthlete('Caio Filho');
    await linkGuardian(child, parent.personId);
    await athleteFor(parent.personId);

    const body = (await me(stranger)).json<Record<string, unknown>>();

    expect(body.derived).toEqual({ athleteIds: [], guardianOfAthleteIds: [] });
    expect(body.actingFor).toEqual([]);
  });

  it('loads derived roles on every request, so a new or removed link shows on the next one', async () => {
    const guardian = await activeUser('Lia Responsável');
    const child = await childAthlete('Davi Filho');
    const { token } = await createSession(connection.db, guardian.id, {
      ip: '10.210.0.2',
      userAgent: 'Vitest/1.0',
    });
    const request = () =>
      app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: `${COOKIE}=${token}` } });

    expect((await request()).json<{ derivedRoles: string[] }>().derivedRoles).toEqual([]);

    await linkGuardian(child, guardian.personId);
    const linked = (await request()).json<{ derived: { guardianOfAthleteIds: string[] } }>();
    expect(linked.derived.guardianOfAthleteIds).toEqual([child]);

    await connection.db
      .delete(athleteGuardians)
      .where(
        and(
          eq(athleteGuardians.athleteId, child),
          eq(athleteGuardians.guardianPersonId, guardian.personId),
        ),
      );
    const unlinked = (await request()).json<{ derivedRoles: string[]; actingFor: unknown[] }>();
    expect(unlinked.derivedRoles).toEqual([]);
    expect(unlinked.actingFor).toEqual([]);
  });

  it('lists an athlete once, as self, when the person is also recorded as their own guardian', async () => {
    const adult = await activeUser('Nina Adulta');
    const selfId = await athleteFor(adult.personId);
    await linkGuardian(selfId, adult.personId);

    const body = (await me(adult)).json<Record<string, unknown>>();

    expect(body.actingFor).toEqual([
      { athleteId: selfId, fullName: 'Nina Adulta', relation: 'self' },
    ]);
  });
});

describe('POST /api/auth/login with derived roles', () => {
  it('returns the derived athlete ids the session will act with', async () => {
    const guardian = await activeUser('Olga Responsável');
    const child = await childAthlete('Téo Filho');
    await linkGuardian(child, guardian.personId);

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: '10.211.0.1',
      headers: { origin: TEST_APP_URL, 'user-agent': 'Vitest/1.0' },
      payload: { email: guardian.email, password: PASSWORD },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<{ derived: unknown }>().derived).toEqual({
      athleteIds: [],
      guardianOfAthleteIds: [child],
    });
  });
});

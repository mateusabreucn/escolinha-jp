import type { StoredRole } from '@escolinha/shared';
import { and, asc, count, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  ENROLLMENT_TEST_NOW,
  nextCpf,
  punctuated,
} from '../../../test/helpers/enrollment-forms.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  auditLogs,
  emailOutbox,
  people,
  users,
  userTokens,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';
import type {
  athleteHistorySchema,
  guardianLinkResultSchema,
  guardianListSchema,
  guardianSchema,
  loginInviteResultSchema,
} from './athletes.schemas.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
/** Under 18 on the test clock's day (2026-11-25). */
const MINOR_BIRTH = '2012-05-10';
/** 26 on the test clock's day. */
const ADULT_BIRTH = '2000-01-01';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;

const db = () => connection.db;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    now: () => ENROLLMENT_TEST_NOW,
  });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

// Callers and fixtures

interface Caller {
  userId: string;
  personId: string;
  cookie: string;
}

let counter = 0;
const uniqueEmail = (prefix: string) => `${prefix}-${counter++}@example.org`;

async function caller(roles: StoredRole[] = []): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: uniqueEmail('responsaveis'),
    password: PASSWORD,
    roles,
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, personId: user.personId, cookie: session.token };
}

let registrationCounter = 7000;

interface TestAthlete {
  id: string;
  personId: string;
  cpf: string;
}

async function createPerson(
  values: { fullName?: string; cpf?: string; contactEmail?: string | null; phone?: string } = {},
): Promise<{ id: string; cpf: string }> {
  const cpf = values.cpf ?? nextCpf();
  const [person] = await db()
    .insert(people)
    .values({
      fullName: values.fullName ?? 'Pessoa Cadastrada',
      cpf,
      phone: values.phone ?? '64988887777',
      contactEmail:
        values.contactEmail === undefined ? 'cadastro@example.org' : values.contactEmail,
    })
    .returning({ id: people.id });
  return { id: person!.id, cpf };
}

async function createAthlete(
  input: { birthDate?: string | null; personId?: string; contactEmail?: string | null } = {},
): Promise<TestAthlete> {
  const cpf = nextCpf();
  const values = {
    fullName: 'Atleta de Teste',
    cpf,
    birthDate: input.birthDate === undefined ? MINOR_BIRTH : input.birthDate,
    contactEmail: input.contactEmail === undefined ? null : input.contactEmail,
  };
  let personId = input.personId;
  if (personId) {
    await db().update(people).set(values).where(eq(people.id, personId));
  } else {
    const [person] = await db().insert(people).values(values).returning({ id: people.id });
    personId = person!.id;
  }
  const [athlete] = await db()
    .insert(athletes)
    .values({
      personId,
      registrationNumber: registrationCounter++,
      emergencyContactName: 'Ana',
      emergencyContactPhone: '64977776666',
      enrolledAt: '2026-02-01',
    })
    .returning({ id: athletes.id });
  return { id: athlete!.id, personId, cpf };
}

async function link(
  athlete: TestAthlete,
  personId: string,
  values: { relationship?: 'mother' | 'father' | 'other'; isPrimary?: boolean } = {},
) {
  await db()
    .insert(athleteGuardians)
    .values({
      athleteId: athlete.id,
      guardianPersonId: personId,
      relationship: values.relationship ?? 'mother',
      isPrimary: values.isPrimary ?? false,
    });
}

/** A guardian with a login, linked to the athlete. */
async function guardianOf(athlete: TestAthlete, isPrimary = true): Promise<Caller> {
  const guardian = await caller();
  await link(athlete, guardian.personId, { isPrimary });
  return guardian;
}

/** An athlete with a login of their own (the "self" case). */
async function selfAthlete(birthDate = MINOR_BIRTH) {
  const self = await caller();
  const athlete = await createAthlete({ personId: self.personId, birthDate });
  return { athlete, self };
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

function call(method: Method, url: string, who: Caller | null, payload?: unknown) {
  return app.inject({
    method,
    url,
    remoteAddress: '10.125.0.7',
    headers: {
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
    },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

const listGuardians = (id: string, who: Caller | null) =>
  call('GET', `/api/athletes/${id}/guardians`, who);
const addGuardian = (id: string, who: Caller | null, body: unknown) =>
  call('POST', `/api/athletes/${id}/guardians`, who, body);
const editGuardian = (id: string, personId: string, who: Caller | null, body: unknown) =>
  call('PATCH', `/api/athletes/${id}/guardians/${personId}`, who, body);
const removeGuardian = (id: string, personId: string, who: Caller | null) =>
  call('DELETE', `/api/athletes/${id}/guardians/${personId}`, who);
const inviteGuardian = (id: string, personId: string, who: Caller | null) =>
  call('POST', `/api/athletes/${id}/guardians/${personId}/invite`, who);
const inviteAthlete = (id: string, who: Caller | null) =>
  call('POST', `/api/athletes/${id}/invite`, who);
const history = (id: string, who: Caller | null) => call('GET', `/api/athletes/${id}/history`, who);

type GuardianBody = z.output<typeof guardianSchema>;
type ListBody = z.output<typeof guardianListSchema>;
type LinkBody = z.output<typeof guardianLinkResultSchema>;
type InviteBody = z.output<typeof loginInviteResultSchema>;
type HistoryBody = z.output<typeof athleteHistorySchema>;
interface ErrorBody {
  error: { code: string; message: string };
}

const newGuardianBody = (overrides: Record<string, unknown> = {}) => ({
  cpf: punctuated(nextCpf()),
  fullName: 'Maria Responsável',
  relationship: 'mother',
  isPrimary: false,
  phone: '(64) 99123-4567',
  contactEmail: ' Maria.Resp@Example.org ',
  ...overrides,
});

/** Everything these routes write: a refused request must leave it identical. */
async function state(athlete: TestAthlete) {
  const links = await db()
    .select()
    .from(athleteGuardians)
    .where(eq(athleteGuardians.athleteId, athlete.id))
    .orderBy(asc(athleteGuardians.guardianPersonId));
  const [peopleTotal] = await db().select({ total: count() }).from(people);
  const [userTotal] = await db().select({ total: count() }).from(users);
  const [tokenTotal] = await db().select({ total: count() }).from(userTokens);
  const [outboxTotal] = await db().select({ total: count() }).from(emailOutbox);
  const [auditTotal] = await db().select({ total: count() }).from(auditLogs);
  return {
    links,
    people: peopleTotal?.total,
    users: userTotal?.total,
    tokens: tokenTotal?.total,
    outbox: outboxTotal?.total,
    audits: auditTotal?.total,
  };
}

async function linksOf(athlete: TestAthlete) {
  return db().select().from(athleteGuardians).where(eq(athleteGuardians.athleteId, athlete.id));
}

async function auditsOf(action: string, entity: string, entityId: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.action, action),
        eq(auditLogs.entity, entity),
        eq(auditLogs.entityId, entityId),
      ),
    )
    .orderBy(asc(auditLogs.id));
}

async function outboxTo(email: string) {
  return db().select().from(emailOutbox).where(eq(emailOutbox.toEmail, email));
}

async function userOf(personId: string) {
  const [row] = await db().select().from(users).where(eq(users.personId, personId));
  return row;
}

// GET /athletes/:id/guardians

describe('GET /athletes/:id/guardians', () => {
  it('lists name, relationship, primary flag, phone, contact email and login status', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const noLogin = await createPerson({ fullName: 'Sem Login', contactEmail: 'sem@example.org' });
    await link(athlete, noLogin.id, { relationship: 'father' });
    const invited = await createTestUser(db(), { email: uniqueEmail('convidado') });
    await link(athlete, invited.personId, { relationship: 'other', isPrimary: true });
    const active = await guardianOf(athlete, false);
    const inactive = await createTestUser(db(), {
      email: uniqueEmail('inativo'),
      password: PASSWORD,
      status: 'inactive',
    });
    await link(athlete, inactive.personId);

    const response = await listGuardians(athlete.id, management);

    expect(response.statusCode).toBe(200);
    const body = response.json<ListBody>();
    expect(body.guardians).toHaveLength(4);
    // The primary guardian comes first.
    expect(body.guardians[0]).toEqual({
      personId: invited.personId,
      fullName: 'Pessoa de Teste',
      relationship: 'other',
      isPrimary: true,
      phone: null,
      contactEmail: null,
      loginStatus: 'invited',
    });
    const byPerson = new Map(body.guardians.map((guardian) => [guardian.personId, guardian]));
    expect(byPerson.get(noLogin.id)).toEqual({
      personId: noLogin.id,
      fullName: 'Sem Login',
      relationship: 'father',
      isPrimary: false,
      phone: '64988887777',
      contactEmail: 'sem@example.org',
      loginStatus: 'none',
    });
    expect(byPerson.get(active.personId)?.loginStatus).toBe('active');
    expect(byPerson.get(inactive.personId)?.loginStatus).toBe('inactive');
    // No CPF leaves the server.
    expect(response.body).not.toContain(noLogin.cpf);
  });

  it('lets the athlete themself and a linked guardian read the list', async () => {
    const { athlete, self } = await selfAthlete();
    const guardian = await guardianOf(athlete);
    for (const who of [self, guardian]) {
      const response = await listGuardians(athlete.id, who);
      expect(response.statusCode).toBe(200);
      expect(response.json<ListBody>().guardians.map((row) => row.personId)).toEqual([
        guardian.personId,
      ]);
    }
  });

  it('answers 404 to a guardian of another athlete, a coach and no role, as for a missing athlete', async () => {
    const athlete = await createAthlete();
    await guardianOf(athlete);
    const other = await createAthlete();
    const otherGuardian = await guardianOf(other);
    for (const who of [otherGuardian, await caller(['coach']), await caller()]) {
      const response = await listGuardians(athlete.id, who);
      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>().error.code).toBe('not_found');
    }
    expect((await listGuardians(MISSING_ID, await caller(['admin']))).statusCode).toBe(404);
  });

  it('answers 401 without a session and 400 to a malformed id', async () => {
    const athlete = await createAthlete();
    expect((await listGuardians(athlete.id, null)).statusCode).toBe(401);
    expect((await listGuardians('not-a-uuid', await caller(['admin']))).statusCode).toBe(400);
  });
});

// POST /athletes/:id/guardians

describe('POST /athletes/:id/guardians', () => {
  it('creates a new person from the body and links them, audited', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const body = newGuardianBody({ isPrimary: true });

    const response = await addGuardian(athlete.id, management, body);

    expect(response.statusCode).toBe(201);
    const result = response.json<LinkBody>();
    expect(result.match).toBe('new');
    expect(result.guardian).toMatchObject({
      fullName: 'Maria Responsável',
      relationship: 'mother',
      isPrimary: true,
      phone: '64991234567',
      contactEmail: 'maria.resp@example.org',
      loginStatus: 'none',
    });
    const [person] = await db()
      .select()
      .from(people)
      .where(eq(people.id, result.guardian.personId));
    expect(person).toMatchObject({
      fullName: 'Maria Responsável',
      cpf: String(body.cpf).replace(/\D/g, ''),
      phone: '64991234567',
      contactEmail: 'maria.resp@example.org',
    });
    expect(await linksOf(athlete)).toEqual([
      expect.objectContaining({
        guardianPersonId: person!.id,
        relationship: 'mother',
        isPrimary: true,
      }),
    ]);
    expect(await auditsOf('person.create', 'person', person!.id)).toHaveLength(1);
    const [linked] = await auditsOf('guardian.link', 'athlete_guardian', athlete.id);
    expect(linked).toMatchObject({ actorUserId: management.userId, ip: '10.125.0.7' });
    expect(linked!.changes).toMatchObject({
      guardianPersonId: { after: person!.id },
      relationship: { after: 'mother' },
      isPrimary: { after: true },
    });
  });

  it('links an existing person by CPF without overwriting or duplicating them (M4-D8)', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const existing = await createPerson({
      fullName: 'Nome Guardado',
      contactEmail: 'guardado@example.org',
      phone: '64911112222',
    });
    const [before] = await db().select().from(people).where(eq(people.id, existing.id));

    const response = await addGuardian(
      athlete.id,
      management,
      newGuardianBody({
        cpf: punctuated(existing.cpf),
        fullName: 'Outro Nome',
        relationship: 'father',
      }),
    );

    expect(response.statusCode).toBe(201);
    const result = response.json<LinkBody>();
    expect(result.match).toBe('existing');
    expect(result.guardian).toMatchObject({
      personId: existing.id,
      fullName: 'Nome Guardado',
      relationship: 'father',
      phone: '64911112222',
      contactEmail: 'guardado@example.org',
    });
    const [after] = await db().select().from(people).where(eq(people.id, existing.id));
    expect(after).toEqual(before);
    const [sameCpf] = await db()
      .select({ total: count() })
      .from(people)
      .where(eq(people.cpf, existing.cpf));
    expect(sameCpf?.total).toBe(1);
    expect(await auditsOf('person.create', 'person', existing.id)).toHaveLength(0);
  });

  it('answers 400 self_guardian when the CPF is the athlete’s own, writing nothing', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const before = await state(athlete);

    const response = await addGuardian(
      athlete.id,
      management,
      newGuardianBody({ cpf: punctuated(athlete.cpf) }),
    );

    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().error.code).toBe('self_guardian');
    expect(await state(athlete)).toEqual(before);
  });

  it('answers 409 already_linked for a person who is already a guardian, writing nothing', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const existing = await createPerson();
    await link(athlete, existing.id);
    const before = await state(athlete);

    const response = await addGuardian(
      athlete.id,
      management,
      newGuardianBody({ cpf: existing.cpf, relationship: 'father' }),
    );

    expect(response.statusCode).toBe(409);
    expect(response.json<ErrorBody>().error.code).toBe('already_linked');
    expect(await state(athlete)).toEqual(before);
  });

  it('makes the new guardian primary and clears the previous primary in the same request', async () => {
    const athlete = await createAthlete();
    const admin = await caller(['admin']);
    const first = await createPerson();
    await link(athlete, first.id, { isPrimary: true });

    const response = await addGuardian(athlete.id, admin, newGuardianBody({ isPrimary: true }));

    expect(response.statusCode).toBe(201);
    const added = response.json<LinkBody>().guardian.personId;
    const links = await linksOf(athlete);
    expect(links.filter((row) => row.isPrimary).map((row) => row.guardianPersonId)).toEqual([
      added,
    ]);
    const [cleared] = await auditsOf('guardian.update', 'athlete_guardian', athlete.id);
    expect(cleared!.changes).toMatchObject({
      guardianPersonId: { before: first.id, after: first.id },
      isPrimary: { before: true, after: false },
    });
  });

  it('answers 400 to an invalid CPF, an unknown relationship or a missing name', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    for (const body of [
      newGuardianBody({ cpf: '111.111.111-11' }),
      newGuardianBody({ relationship: 'neighbour' }),
      newGuardianBody({ fullName: '   ' }),
      newGuardianBody({ contactEmail: 'not-an-email' }),
    ]) {
      const response = await addGuardian(athlete.id, management, body);
      expect(response.statusCode).toBe(400);
    }
    expect(await linksOf(athlete)).toEqual([]);
  });

  it('answers 403 to a guardian, the athlete, a coach and no role, with nothing written', async () => {
    const { athlete, self } = await selfAthlete();
    const guardian = await guardianOf(athlete);
    const denied = [guardian, self, await caller(['coach']), await caller()];
    const before = await state(athlete);
    for (const who of denied) {
      const response = await addGuardian(athlete.id, who, newGuardianBody());
      expect(response.statusCode).toBe(403);
    }
    expect(await state(athlete)).toEqual(before);
  });

  it('answers 401 without a session and 404 for a missing athlete', async () => {
    const athlete = await createAthlete();
    expect((await addGuardian(athlete.id, null, newGuardianBody())).statusCode).toBe(401);
    const response = await addGuardian(MISSING_ID, await caller(['admin']), newGuardianBody());
    expect(response.statusCode).toBe(404);
  });

  it('shows the new link in the athlete’s history', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    await addGuardian(athlete.id, management, newGuardianBody());

    const response = await history(athlete.id, management);

    expect(response.statusCode).toBe(200);
    const entries = response.json<HistoryBody>().entries;
    expect(entries.map((entry) => [entry.action, entry.entity])).toContainEqual([
      'guardian.link',
      'athlete_guardian',
    ]);
  });
});

// PATCH /athletes/:id/guardians/:personId

describe('PATCH /athletes/:id/guardians/:personId', () => {
  it('changes the relationship, audited as guardian.update', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const person = await createPerson();
    await link(athlete, person.id, { relationship: 'mother' });

    const response = await editGuardian(athlete.id, person.id, management, {
      relationship: 'legal_guardian',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<GuardianBody>()).toMatchObject({
      personId: person.id,
      relationship: 'legal_guardian',
      isPrimary: false,
    });
    const [entry] = await auditsOf('guardian.update', 'athlete_guardian', athlete.id);
    expect(entry!.changes).toMatchObject({
      guardianPersonId: { before: person.id, after: person.id },
      relationship: { before: 'mother', after: 'legal_guardian' },
    });
  });

  it('sets a new primary and clears the old one', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const first = await createPerson();
    const second = await createPerson();
    await link(athlete, first.id, { isPrimary: true });
    await link(athlete, second.id);

    const response = await editGuardian(athlete.id, second.id, management, { isPrimary: true });

    expect(response.statusCode).toBe(200);
    const primaries = (await linksOf(athlete)).filter((row) => row.isPrimary);
    expect(primaries.map((row) => row.guardianPersonId)).toEqual([second.id]);
    expect(await auditsOf('guardian.update', 'athlete_guardian', athlete.id)).toHaveLength(2);
  });

  it('leaves exactly one primary when two "set primary" requests run at once', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const first = await createPerson();
    const second = await createPerson();
    const third = await createPerson();
    await link(athlete, first.id, { isPrimary: true });
    await link(athlete, second.id);
    await link(athlete, third.id);

    const responses = await Promise.all([
      editGuardian(athlete.id, second.id, management, { isPrimary: true }),
      editGuardian(athlete.id, third.id, management, { isPrimary: true }),
    ]);

    expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);
    const primaries = (await linksOf(athlete)).filter((row) => row.isPrimary);
    expect(primaries).toHaveLength(1);
    expect([second.id, third.id]).toContain(primaries[0]!.guardianPersonId);
  });

  it('answers 404 guardian_not_found for a person who is not linked, and 400 to an empty body', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const stranger = await createPerson();
    const response = await editGuardian(athlete.id, stranger.id, management, {
      relationship: 'father',
    });
    expect(response.statusCode).toBe(404);
    expect(response.json<ErrorBody>().error.code).toBe('guardian_not_found');
    expect((await editGuardian(athlete.id, stranger.id, management, {})).statusCode).toBe(400);
  });

  it('answers 403 to a guardian, the athlete, a coach and no role, with nothing written', async () => {
    const { athlete, self } = await selfAthlete();
    const guardian = await guardianOf(athlete);
    const denied = [guardian, self, await caller(['coach']), await caller()];
    const before = await state(athlete);
    for (const who of denied) {
      const response = await editGuardian(athlete.id, guardian.personId, who, {
        relationship: 'father',
      });
      expect(response.statusCode).toBe(403);
    }
    expect(await state(athlete)).toEqual(before);
    expect(
      (await editGuardian(athlete.id, guardian.personId, null, { relationship: 'father' }))
        .statusCode,
    ).toBe(401);
  });
});

describe('PATCH /athletes/:id/guardians/:personId, contact data (M4-D26)', () => {
  it('changes the email and phone for every athlete the person is linked to, audited as person.update', async () => {
    const athlete = await createAthlete();
    const sibling = await createAthlete();
    const management = await caller(['management']);
    const person = await createPerson({ contactEmail: 'velho@example.org', phone: '64911112222' });
    await link(athlete, person.id);
    await link(sibling, person.id);

    const response = await editGuardian(athlete.id, person.id, management, {
      contactEmail: ' Novo.Email@Example.org ',
      phone: '(64) 99888-7766',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<GuardianBody>()).toMatchObject({
      personId: person.id,
      contactEmail: 'novo.email@example.org',
      phone: '64998887766',
    });
    const siblings = await listGuardians(sibling.id, management);
    expect(siblings.json<ListBody>().guardians[0]).toMatchObject({
      contactEmail: 'novo.email@example.org',
      phone: '64998887766',
    });
    const [entry] = await auditsOf('person.update', 'person', person.id);
    expect(entry!.changes).toMatchObject({
      contactEmail: { before: 'velho@example.org', after: 'novo.email@example.org' },
      phone: { before: '64911112222', after: '64998887766' },
    });
    expect(await auditsOf('guardian.update', 'athlete_guardian', athlete.id)).toHaveLength(0);
  });

  it('clears the email with null or an empty string, and audits nothing when nothing changed', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const first = await createPerson({ contactEmail: 'a@example.org' });
    const second = await createPerson({ contactEmail: 'b@example.org' });
    await link(athlete, first.id);
    await link(athlete, second.id);

    const nulled = await editGuardian(athlete.id, first.id, management, { contactEmail: null });
    const emptied = await editGuardian(athlete.id, second.id, management, { contactEmail: '' });
    expect(nulled.json<GuardianBody>().contactEmail).toBeNull();
    expect(emptied.json<GuardianBody>().contactEmail).toBeNull();

    const before = await state(athlete);
    const same = await editGuardian(athlete.id, first.id, management, { contactEmail: null });
    expect(same.statusCode).toBe(200);
    expect(await state(athlete)).toEqual(before);
  });

  it('changes the link and the contact data in one request, each audited as its own action', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const person = await createPerson();
    await link(athlete, person.id, { relationship: 'mother' });

    const response = await editGuardian(athlete.id, person.id, management, {
      relationship: 'father',
      phone: '64977770000',
    });

    expect(response.statusCode).toBe(200);
    expect(await auditsOf('guardian.update', 'athlete_guardian', athlete.id)).toHaveLength(1);
    expect(await auditsOf('person.update', 'person', person.id)).toHaveLength(1);
  });

  it('answers 400 to an invalid email or phone, writing nothing', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const person = await createPerson();
    await link(athlete, person.id);
    const before = await state(athlete);
    for (const body of [{ contactEmail: 'not-an-email' }, { phone: '123' }, { phone: null }]) {
      expect((await editGuardian(athlete.id, person.id, management, body)).statusCode).toBe(400);
    }
    expect(await state(athlete)).toEqual(before);
  });

  it('answers 403 to a guardian, the athlete, a coach and no role, leaving the person unchanged', async () => {
    const { athlete, self } = await selfAthlete();
    const guardian = await guardianOf(athlete);
    const denied = [guardian, self, await caller(['coach']), await caller()];
    const before = await state(athlete);
    const [stored] = await db().select().from(people).where(eq(people.id, guardian.personId));
    for (const who of denied) {
      const response = await editGuardian(athlete.id, guardian.personId, who, {
        contactEmail: 'invasor@example.org',
        phone: '64900000000',
      });
      expect(response.statusCode).toBe(403);
    }
    expect(await state(athlete)).toEqual(before);
    const [after] = await db().select().from(people).where(eq(people.id, guardian.personId));
    expect(after).toEqual(stored);
  });

  it('does not change the login email of a person who already has a login', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const guardian = await guardianOf(athlete);
    const loginEmail = (await userOf(guardian.personId))!.email;

    const response = await editGuardian(athlete.id, guardian.personId, management, {
      contactEmail: 'outro-contato@example.org',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<GuardianBody>()).toMatchObject({
      contactEmail: 'outro-contato@example.org',
      loginStatus: 'active',
    });
    expect((await userOf(guardian.personId))!.email).toBe(loginEmail);
  });

  it('lets the invite go to the corrected email after a 409 no_contact_email', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const person = await createPerson({ contactEmail: null });
    await link(athlete, person.id);
    const target = uniqueEmail('corrigido');

    expect((await inviteGuardian(athlete.id, person.id, management)).statusCode).toBe(409);
    expect(
      (await editGuardian(athlete.id, person.id, management, { contactEmail: target })).statusCode,
    ).toBe(200);
    const invite = await inviteGuardian(athlete.id, person.id, management);

    expect(invite.statusCode).toBe(200);
    expect(invite.json<InviteBody>()).toMatchObject({ loginStatus: 'invited', email: target });
    expect(await outboxTo(target)).toHaveLength(1);
  });
});

// DELETE /athletes/:id/guardians/:personId

describe('DELETE /athletes/:id/guardians/:personId', () => {
  it('answers 409 last_guardian for a minor’s only guardian, writing nothing', async () => {
    const athlete = await createAthlete({ birthDate: MINOR_BIRTH });
    const management = await caller(['management']);
    const person = await createPerson();
    await link(athlete, person.id, { isPrimary: true });
    const before = await state(athlete);

    const response = await removeGuardian(athlete.id, person.id, management);

    expect(response.statusCode).toBe(409);
    expect(response.json<ErrorBody>().error.code).toBe('last_guardian');
    expect(await state(athlete)).toEqual(before);
  });

  it('treats an athlete with no stored birth date as a minor', async () => {
    const athlete = await createAthlete({ birthDate: null });
    const management = await caller(['management']);
    const person = await createPerson();
    await link(athlete, person.id);
    const response = await removeGuardian(athlete.id, person.id, management);
    expect(response.statusCode).toBe(409);
    expect(await linksOf(athlete)).toHaveLength(1);
  });

  it('removes an adult’s last guardian, audited as guardian.unlink', async () => {
    const athlete = await createAthlete({ birthDate: ADULT_BIRTH });
    const management = await caller(['management']);
    const person = await createPerson();
    await link(athlete, person.id, { relationship: 'father', isPrimary: true });

    const response = await removeGuardian(athlete.id, person.id, management);

    expect(response.statusCode).toBe(204);
    expect(await linksOf(athlete)).toEqual([]);
    const [entry] = await auditsOf('guardian.unlink', 'athlete_guardian', athlete.id);
    expect(entry).toMatchObject({ actorUserId: management.userId });
    expect(entry!.changes).toMatchObject({
      guardianPersonId: { before: person.id },
      relationship: { before: 'father' },
      isPrimary: { before: true },
    });
    // The person stays.
    expect(await db().select().from(people).where(eq(people.id, person.id))).toHaveLength(1);
  });

  it('removes a minor’s primary guardian when another remains, leaving no one primary', async () => {
    const athlete = await createAthlete({ birthDate: MINOR_BIRTH });
    const management = await caller(['management']);
    const primary = await createPerson();
    const other = await createPerson();
    await link(athlete, primary.id, { isPrimary: true });
    await link(athlete, other.id);

    const response = await removeGuardian(athlete.id, primary.id, management);

    expect(response.statusCode).toBe(204);
    expect(await linksOf(athlete)).toEqual([
      expect.objectContaining({ guardianPersonId: other.id, isPrimary: false }),
    ]);
  });

  it('keeps one guardian of a minor when both are removed at once', async () => {
    const management = await caller(['management']);
    // Several athletes at once, so the two unlinks of each really overlap.
    const cases = await Promise.all(
      Array.from({ length: 6 }, async () => {
        const athlete = await createAthlete({ birthDate: MINOR_BIRTH });
        const first = await createPerson();
        const second = await createPerson();
        await link(athlete, first.id, { isPrimary: true });
        await link(athlete, second.id);
        return { athlete, first, second };
      }),
    );

    const results = await Promise.all(
      cases.map(({ athlete, first, second }) =>
        Promise.all([
          removeGuardian(athlete.id, first.id, management),
          removeGuardian(athlete.id, second.id, management),
        ]),
      ),
    );

    for (const [index, responses] of results.entries()) {
      expect(responses.map((response) => response.statusCode).sort()).toEqual([204, 409]);
      expect(await linksOf(cases[index]!.athlete)).toHaveLength(1);
    }
  });

  it('answers 404 guardian_not_found for a person who is not linked', async () => {
    const athlete = await createAthlete({ birthDate: ADULT_BIRTH });
    const response = await removeGuardian(
      athlete.id,
      (await createPerson()).id,
      await caller(['admin']),
    );
    expect(response.statusCode).toBe(404);
    expect(response.json<ErrorBody>().error.code).toBe('guardian_not_found');
  });

  it('answers 403 to a guardian, the athlete, a coach and no role, with nothing written', async () => {
    const { athlete, self } = await selfAthlete(ADULT_BIRTH);
    const guardian = await guardianOf(athlete);
    const denied = [guardian, self, await caller(['coach']), await caller()];
    const before = await state(athlete);
    for (const who of denied) {
      const response = await removeGuardian(athlete.id, guardian.personId, who);
      expect(response.statusCode).toBe(403);
    }
    expect(await state(athlete)).toEqual(before);
    expect((await removeGuardian(athlete.id, guardian.personId, null)).statusCode).toBe(401);
  });
});

// POST /athletes/:id/guardians/:personId/invite

describe('POST /athletes/:id/guardians/:personId/invite', () => {
  it('creates an invited user from the contact email, queues the invite and audits user.invite', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const email = uniqueEmail('mae');
    const person = await createPerson({ contactEmail: `  ${email.toUpperCase()} ` });
    await link(athlete, person.id, { isPrimary: true });

    const response = await inviteGuardian(athlete.id, person.id, management);

    expect(response.statusCode).toBe(200);
    expect(response.json<InviteBody>()).toEqual({ loginStatus: 'invited', email, resent: false });
    const user = await userOf(person.id);
    expect(user).toMatchObject({ email, status: 'invited', passwordHash: null });
    expect(await outboxTo(email)).toEqual([
      expect.objectContaining({ template: 'invite', status: 'queued' }),
    ]);
    const [entry] = await auditsOf('user.invite', 'user', user!.id);
    expect(entry).toMatchObject({ actorUserId: management.userId });
    const list = (await listGuardians(athlete.id, management)).json<ListBody>();
    expect(list.guardians[0]?.loginStatus).toBe('invited');
  });

  it('resends the invite to a guardian who is already invited', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const invited = await createTestUser(db(), { email: uniqueEmail('reenvio') });
    await link(athlete, invited.personId);
    const [usersBefore] = await db().select({ total: count() }).from(users);

    const response = await inviteGuardian(athlete.id, invited.personId, management);

    expect(response.statusCode).toBe(200);
    expect(response.json<InviteBody>()).toEqual({
      loginStatus: 'invited',
      email: invited.email,
      resent: true,
    });
    const [usersAfter] = await db().select({ total: count() }).from(users);
    expect(usersAfter?.total).toBe(usersBefore?.total);
    expect(await outboxTo(invited.email)).toHaveLength(1);
    expect(await auditsOf('user.invite', 'user', invited.id)).toHaveLength(1);
  });

  it('fixes a typo in an invited login: the login email becomes the contact email and a fresh invite goes out', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const wrong = await createTestUser(db(), { email: uniqueEmail('erro-digitacao') });
    const right = uniqueEmail('certo');
    await db().update(people).set({ contactEmail: right }).where(eq(people.id, wrong.personId));
    await link(athlete, wrong.personId);

    const response = await inviteGuardian(athlete.id, wrong.personId, management);

    expect(response.statusCode).toBe(200);
    expect(response.json<InviteBody>()).toEqual({
      loginStatus: 'invited',
      email: right,
      resent: true,
    });
    expect((await userOf(wrong.personId))!.email).toBe(right);
    expect(await outboxTo(right)).toEqual([expect.objectContaining({ template: 'invite' })]);
    expect(await outboxTo(wrong.email)).toEqual([]);
    const [update] = await auditsOf('user.update', 'user', wrong.id);
    expect(update).toMatchObject({ actorUserId: management.userId });
    expect(update!.changes).toMatchObject({
      email: { before: wrong.email, after: right },
    });
    expect(await auditsOf('user.invite', 'user', wrong.id)).toHaveLength(1);
  });

  it('never changes the login email of an active or inactive login, and 409s email_conflict for another login’s email', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const owner = await createTestUser(db(), { email: uniqueEmail('dono-do-email') });
    const statuses = ['active', 'inactive'] as const;
    for (const status of statuses) {
      const user = await createTestUser(db(), {
        email: uniqueEmail(`login-${status}`),
        password: PASSWORD,
        status,
      });
      await db()
        .update(people)
        .set({ contactEmail: uniqueEmail('contato') })
        .where(eq(people.id, user.personId));
      await link(athlete, user.personId);
      const response = await inviteGuardian(athlete.id, user.personId, management);
      expect(response.statusCode).toBe(409);
      expect(response.json<ErrorBody>().error.code).toBe('has_login');
      expect((await userOf(user.personId))!.email).toBe(user.email);
      expect(await auditsOf('user.update', 'user', user.id)).toEqual([]);
    }
    const invited = await createTestUser(db(), { email: uniqueEmail('convidado-errado') });
    await db()
      .update(people)
      .set({ contactEmail: owner.email })
      .where(eq(people.id, invited.personId));
    await link(athlete, invited.personId);
    const before = await state(athlete);

    const conflict = await inviteGuardian(athlete.id, invited.personId, management);

    expect(conflict.statusCode).toBe(409);
    expect(conflict.json<ErrorBody>().error.code).toBe('email_conflict');
    expect((await userOf(invited.personId))!.email).toBe(invited.email);
    expect(await state(athlete)).toEqual(before);
  });

  it('answers 409 has_login for a guardian with an active or inactive login, writing nothing', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const active = await guardianOf(athlete);
    const inactive = await createTestUser(db(), {
      email: uniqueEmail('inativo'),
      password: PASSWORD,
      status: 'inactive',
    });
    await link(athlete, inactive.personId);
    const before = await state(athlete);
    for (const personId of [active.personId, inactive.personId]) {
      const response = await inviteGuardian(athlete.id, personId, management);
      expect(response.statusCode).toBe(409);
      expect(response.json<ErrorBody>().error.code).toBe('has_login');
    }
    expect(await state(athlete)).toEqual(before);
  });

  it('answers 409 email_conflict when the contact email is another person’s login, writing nothing', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const owner = await createTestUser(db(), { email: uniqueEmail('dono'), password: PASSWORD });
    const person = await createPerson({ contactEmail: owner.email });
    await link(athlete, person.id);
    const before = await state(athlete);

    const response = await inviteGuardian(athlete.id, person.id, management);

    expect(response.statusCode).toBe(409);
    expect(response.json<ErrorBody>().error.code).toBe('email_conflict');
    expect(await state(athlete)).toEqual(before);
    expect(await userOf(person.id)).toBeUndefined();
  });

  it('answers 409 no_contact_email for a guardian without a contact email', async () => {
    const athlete = await createAthlete();
    const management = await caller(['management']);
    const person = await createPerson({ contactEmail: null });
    await link(athlete, person.id);
    const before = await state(athlete);

    const response = await inviteGuardian(athlete.id, person.id, management);

    expect(response.statusCode).toBe(409);
    expect(response.json<ErrorBody>().error.code).toBe('no_contact_email');
    expect(await state(athlete)).toEqual(before);
  });

  it('answers 404 guardian_not_found for a person who is not this athlete’s guardian', async () => {
    const athlete = await createAthlete();
    const other = await createAthlete();
    const person = await createPerson({ contactEmail: uniqueEmail('outro') });
    await link(other, person.id);
    const admin = await caller(['admin']);
    const before = await state(athlete);

    const response = await inviteGuardian(athlete.id, person.id, admin);

    expect(response.statusCode).toBe(404);
    expect(response.json<ErrorBody>().error.code).toBe('guardian_not_found');
    expect(await state(athlete)).toEqual(before);
  });

  it('answers 403 to a guardian, the athlete, a coach and no role, with nothing written', async () => {
    const { athlete, self } = await selfAthlete();
    const guardian = await guardianOf(athlete);
    const person = await createPerson({ contactEmail: uniqueEmail('negado') });
    await link(athlete, person.id);
    const denied = [guardian, self, await caller(['coach']), await caller()];
    const before = await state(athlete);
    for (const who of denied) {
      const response = await inviteGuardian(athlete.id, person.id, who);
      expect(response.statusCode).toBe(403);
    }
    expect(await state(athlete)).toEqual(before);
    expect((await inviteGuardian(athlete.id, person.id, null)).statusCode).toBe(401);
  });
});

// POST /athletes/:id/invite (an adult athlete's own login, M4-D24)

describe('POST /athletes/:id/invite', () => {
  it('invites an adult athlete from their contact email and audits user.invite', async () => {
    const email = uniqueEmail('adulto');
    const athlete = await createAthlete({ birthDate: ADULT_BIRTH, contactEmail: email });
    const management = await caller(['management']);

    const response = await inviteAthlete(athlete.id, management);

    expect(response.statusCode).toBe(200);
    expect(response.json<InviteBody>()).toEqual({ loginStatus: 'invited', email, resent: false });
    const user = await userOf(athlete.personId);
    expect(user).toMatchObject({ email, status: 'invited' });
    expect(await outboxTo(email)).toHaveLength(1);
    expect(await auditsOf('user.invite', 'user', user!.id)).toHaveLength(1);
  });

  it('resends the invite to an adult athlete who is already invited', async () => {
    const invited = await createTestUser(db(), { email: uniqueEmail('atleta-convidado') });
    const athlete = await createAthlete({ birthDate: ADULT_BIRTH, personId: invited.personId });

    const response = await inviteAthlete(athlete.id, await caller(['admin']));

    expect(response.statusCode).toBe(200);
    expect(response.json<InviteBody>()).toEqual({
      loginStatus: 'invited',
      email: invited.email,
      resent: true,
    });
    expect(await outboxTo(invited.email)).toHaveLength(1);
  });

  it('fixes a typo in an invited adult athlete’s login from their contact email', async () => {
    const invited = await createTestUser(db(), { email: uniqueEmail('atleta-errado') });
    const right = uniqueEmail('atleta-certo');
    const athlete = await createAthlete({
      birthDate: ADULT_BIRTH,
      personId: invited.personId,
      contactEmail: right,
    });
    const management = await caller(['management']);

    const response = await inviteAthlete(athlete.id, management);

    expect(response.statusCode).toBe(200);
    expect(response.json<InviteBody>()).toEqual({
      loginStatus: 'invited',
      email: right,
      resent: true,
    });
    expect((await userOf(invited.personId))!.email).toBe(right);
    const [update] = await auditsOf('user.update', 'user', invited.id);
    expect(update!.changes).toMatchObject({ email: { before: invited.email, after: right } });
    expect(await outboxTo(right)).toHaveLength(1);
    expect(await auditsOf('user.invite', 'user', invited.id)).toHaveLength(1);
  });

  it('answers 409 athlete_minor for a minor or an athlete with no birth date, writing nothing', async () => {
    const management = await caller(['management']);
    for (const birthDate of [MINOR_BIRTH, null]) {
      const athlete = await createAthlete({ birthDate, contactEmail: uniqueEmail('menor') });
      const before = await state(athlete);
      const response = await inviteAthlete(athlete.id, management);
      expect(response.statusCode).toBe(409);
      expect(response.json<ErrorBody>().error.code).toBe('athlete_minor');
      expect(await state(athlete)).toEqual(before);
    }
  });

  it('answers 409 has_login for an athlete with an active login, and email_conflict for another person’s email', async () => {
    const management = await caller(['management']);
    const { athlete: active } = await selfAthlete(ADULT_BIRTH);
    const activeResponse = await inviteAthlete(active.id, management);
    expect(activeResponse.statusCode).toBe(409);
    expect(activeResponse.json<ErrorBody>().error.code).toBe('has_login');

    const owner = await createTestUser(db(), { email: uniqueEmail('dono-atleta') });
    const athlete = await createAthlete({ birthDate: ADULT_BIRTH, contactEmail: owner.email });
    const before = await state(athlete);
    const conflict = await inviteAthlete(athlete.id, management);
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json<ErrorBody>().error.code).toBe('email_conflict');
    expect(await state(athlete)).toEqual(before);
  });

  it('answers 409 no_contact_email for an adult athlete without a contact email', async () => {
    const athlete = await createAthlete({ birthDate: ADULT_BIRTH, contactEmail: null });
    const response = await inviteAthlete(athlete.id, await caller(['management']));
    expect(response.statusCode).toBe(409);
    expect(response.json<ErrorBody>().error.code).toBe('no_contact_email');
  });

  it('answers 403 to a guardian, a coach and no role, with nothing written', async () => {
    const athlete = await createAthlete({
      birthDate: ADULT_BIRTH,
      contactEmail: uniqueEmail('negado-atleta'),
    });
    const guardian = await guardianOf(athlete);
    const denied = [guardian, await caller(['coach']), await caller()];
    const before = await state(athlete);
    for (const who of denied) {
      const response = await inviteAthlete(athlete.id, who);
      expect(response.statusCode).toBe(403);
    }
    expect(await state(athlete)).toEqual(before);
    expect((await inviteAthlete(athlete.id, null)).statusCode).toBe(401);
    expect((await inviteAthlete(MISSING_ID, await caller(['admin']))).statusCode).toBe(404);
  });

  it('answers 403 to the athlete themself', async () => {
    const { athlete, self } = await selfAthlete(ADULT_BIRTH);
    const before = await state(athlete);
    expect((await inviteAthlete(athlete.id, self)).statusCode).toBe(403);
    expect(await state(athlete)).toEqual(before);
  });
});

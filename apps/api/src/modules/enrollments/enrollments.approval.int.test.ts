import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEnrollmentFormSchema, type StoredRole } from '@escolinha/shared';
import { asc, count, eq, inArray } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adultForm,
  ENROLLMENT_TEST_NOW,
  minorForm as baseMinorForm,
  nextCpf,
  punctuated,
  TRACKED_ALLERGY,
  TRACKED_INCOME,
  TRACKED_NOTES,
} from '../../../test/helpers/enrollment-forms.js';
import { fixtures, multipartForm, type FormPart } from '../../../test/helpers/files.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteDocuments,
  athleteGuardians,
  athleteModalities,
  athletes,
  athleteSocioeconomic,
  auditLogs,
  documentTypes,
  emailOutbox,
  enrollmentFiles,
  enrollments,
  modalities,
  people,
  users,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';
import { seedCatalogDefaults } from '../catalogs/catalogs.seed.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
/** The approval day on the test clock (2026-11-25 in Rio Verde). */
const TODAY = '2026-11-25';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
let identityTypeId: string;
let residenceTypeId: string;
let sprintId: string;

const db = () => connection.db;
const formSchema = createEnrollmentFormSchema(() => ENROLLMENT_TEST_NOW);

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  await seedCatalogDefaults(connection.db);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-enrollment-approval-'));
  app = await buildApp({
    config: testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir }),
    db: connection.db,
    now: () => ENROLLMENT_TEST_NOW,
  });
  const types = await db().select().from(documentTypes);
  identityTypeId = types.find((type) => type.code === 'athlete_identity')!.id;
  residenceTypeId = types.find((type) => type.code === 'proof_of_residence')!.id;
  const [sprint] = await db().select().from(modalities).where(eq(modalities.name, 'Velocidade'));
  sprintId = sprint!.id;
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

interface Caller {
  userId: string;
  personId: string;
  cookie: string;
}

let counter = 0;
const uniqueEmail = (prefix: string) => `${prefix}-${counter++}@example.org`;

async function caller(roles: StoredRole[]): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: uniqueEmail('aprovacao'),
    password: PASSWORD,
    roles,
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, personId: user.personId, cookie: session.token };
}

function call(method: 'GET' | 'POST' | 'PATCH', url: string, who: Caller | null, body?: object) {
  return app.inject({
    method,
    url,
    remoteAddress: '10.127.0.1',
    headers: {
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
    },
    ...(body === undefined ? {} : { payload: body }),
  });
}

const preview = (id: string, who: Caller | null) =>
  call('GET', `/api/enrollments/${id}/approval-preview`, who);
const approve = (id: string, who: Caller | null) =>
  call('POST', `/api/enrollments/${id}/approve`, who);

/** Stores an enrollment as the public route would (the parsed snapshot), without the rate limit. */
async function enrollment(
  form: unknown,
  status: 'pending' | 'in_review' | 'approved' | 'rejected' = 'pending',
): Promise<typeof enrollments.$inferSelect> {
  const [row] = await db()
    .insert(enrollments)
    .values({
      protocol: `INS-2026-${String(9000 + counter++)}`,
      status,
      formData: formSchema.parse(form),
      submittedAt: ENROLLMENT_TEST_NOW,
    })
    .returning();
  return row!;
}

let ipCounter = 1;
/** Submits through the public route with documents, so the files are real stored files. */
async function submittedWithFiles(
  form: unknown,
  documents: { typeId: string; content: Buffer }[],
): Promise<typeof enrollments.$inferSelect> {
  const parts: FormPart[] = [{ name: 'snapshot', value: JSON.stringify(form) }];
  for (const document of documents) parts.push({ name: 'documentTypeIds', value: document.typeId });
  documents.forEach((document, index) =>
    parts.push({ name: 'documents', filename: `doc-${index}.pdf`, content: document.content }),
  );
  const { payload, headers } = multipartForm(parts);
  const response = await app.inject({
    method: 'POST',
    url: '/api/public/enrollments',
    remoteAddress: `10.127.1.${ipCounter++}`,
    headers: { ...headers, origin: TEST_APP_URL },
    payload,
  });
  expect(response.statusCode).toBe(201);
  const { protocol } = response.json<{ protocol: string }>();
  const [row] = await db().select().from(enrollments).where(eq(enrollments.protocol, protocol));
  return row!;
}

/** A minor's form whose guardian has an email no other test uses. */
function minorForm(options: Parameters<typeof baseMinorForm>[0] = {}) {
  const form = baseMinorForm(options);
  form.guardians[0]!.email = uniqueEmail('responsavel');
  return form;
}

/** A minor with two guardians, each with their own email. */
function minorWithTwoGuardians() {
  const form = minorForm({ modalityIds: [sprintId] });
  form.guardians = [
    {
      fullName: 'Carla Souza',
      cpf: punctuated(nextCpf()),
      relationship: 'mother',
      phone: '(64) 99999-0000',
      email: uniqueEmail('carla'),
    },
    {
      fullName: 'Paulo Souza',
      cpf: punctuated(nextCpf()),
      relationship: 'father',
      phone: '(64) 99999-1111',
      email: uniqueEmail('paulo'),
    },
  ];
  return form;
}

const digits = (cpf: unknown) => String(cpf).replace(/\D/g, '');

async function personByCpf(cpf: string) {
  return db()
    .select()
    .from(people)
    .where(eq(people.cpf, digits(cpf)));
}

async function outboxTo(email: string) {
  return db().select().from(emailOutbox).where(eq(emailOutbox.toEmail, email));
}

/** Every table approval writes, to prove a refused call changed nothing. */
async function databaseState() {
  const total = async (table: PgTable) => (await db().select({ n: count() }).from(table))[0]!.n;
  return {
    enrollments: await db().select().from(enrollments).orderBy(asc(enrollments.id)),
    people: await total(people),
    athletes: await total(athletes),
    guardians: await total(athleteGuardians),
    modalities: await total(athleteModalities),
    socioeconomic: await total(athleteSocioeconomic),
    documents: await total(athleteDocuments),
    users: await total(users),
    outbox: await total(emailOutbox),
    audit: await total(auditLogs),
  };
}

interface PersonPreview {
  fullName: string;
  match: 'new' | 'existing';
  personId: string | null;
  differences: { field: string; formValue: string | null; storedValue: string | null }[];
  login: { outcome: string; email: string | null };
}

interface PreviewBody {
  enrollmentId: string;
  athlete: PersonPreview & { minor: boolean };
  guardians: (PersonPreview & { relationship: string; isPrimary: boolean })[];
  modalities: { id: string; name: string }[];
  documents: {
    fileId: string;
    documentTypeId: string;
    documentTypeName: string;
    version: number;
  }[];
  blockingProblems: {
    code: string;
    message: string;
    subject: 'athlete' | 'guardian';
    guardianIndex: number | null;
  }[];
}

interface ApprovalBody {
  athleteId: string;
  registrationNumber: number;
  enrollment: { id: string; status: string; reviewedBy: string; reviewedAt: string };
}

describe('GET /api/enrollments/:id/approval-preview', () => {
  it('shows a minor with two new guardians as all new, the guardians invited and nothing blocking', async () => {
    const management = await caller(['management']);
    const form = minorWithTwoGuardians();
    const row = await enrollment(form);

    const response = await preview(row.id, management);

    expect(response.statusCode).toBe(200);
    const body = response.json<PreviewBody>();
    expect(body.enrollmentId).toBe(row.id);
    expect(body.athlete).toMatchObject({
      fullName: 'Maria Souza',
      match: 'new',
      personId: null,
      differences: [],
      minor: true,
      login: { outcome: 'no_email', email: null },
    });
    expect(body.guardians).toEqual([
      expect.objectContaining({
        fullName: 'Carla Souza',
        match: 'new',
        relationship: 'mother',
        isPrimary: true,
        login: { outcome: 'will_invite', email: form.guardians[0]!.email },
      }),
      expect.objectContaining({
        fullName: 'Paulo Souza',
        match: 'new',
        relationship: 'father',
        isPrimary: false,
        login: { outcome: 'will_invite', email: form.guardians[1]!.email },
      }),
    ]);
    expect(body.modalities).toEqual([{ id: sprintId, name: 'Velocidade' }]);
    expect(body.blockingProblems).toEqual([]);
    for (const tracked of [TRACKED_ALLERGY, TRACKED_NOTES, TRACKED_INCOME]) {
      expect(response.body).not.toContain(tracked);
    }
  });

  it('shows an existing guardian matched by CPF, with the differences, and that they have a login', async () => {
    const management = await caller(['management']);
    const existing = await createTestUser(db(), {
      email: uniqueEmail('mae-existente'),
      fullName: 'Carla Souza Lima',
    });
    const cpf = nextCpf();
    await db()
      .update(people)
      .set({ cpf, phone: '64911112222' })
      .where(eq(people.id, existing.personId));
    const form = minorForm({ guardianCpf: cpf });
    const row = await enrollment(form);

    const body = (await preview(row.id, management)).json<PreviewBody>();

    expect(body.guardians[0]).toMatchObject({
      match: 'existing',
      personId: existing.personId,
      login: { outcome: 'has_login', email: existing.email },
    });
    expect(body.guardians[0]!.differences).toEqual(
      expect.arrayContaining([
        { field: 'fullName', formValue: 'Carla Souza', storedValue: 'Carla Souza Lima' },
        { field: 'phone', formValue: '64999990000', storedValue: '64911112222' },
      ]),
    );
    expect(body.blockingProblems).toEqual([]);
  });

  it('lists the blocking problems: already an athlete, and an email used by another login', async () => {
    const management = await caller(['management']);
    const athleteCpf = nextCpf();
    const [person] = await db()
      .insert(people)
      .values({ fullName: 'Já Atleta', cpf: athleteCpf })
      .returning();
    await db()
      .insert(athletes)
      .values({ personId: person!.id, registrationNumber: 70_000 + counter++, enrolledAt: TODAY });
    const someoneElse = await createTestUser(db(), { email: uniqueEmail('outra') });
    const form = minorForm({ cpf: athleteCpf });
    form.guardians[0]!.email = someoneElse.email;
    const row = await enrollment(form);

    const body = (await preview(row.id, management)).json<PreviewBody>();

    expect(body.athlete).toMatchObject({ match: 'existing', personId: person!.id });
    expect(body.guardians[0]!.login).toEqual({
      outcome: 'email_conflict',
      email: someoneElse.email,
    });
    expect(body.blockingProblems.map((problem) => [problem.code, problem.subject])).toEqual([
      ['already_athlete', 'athlete'],
      ['email_conflict', 'guardian'],
    ]);
    expect(body.blockingProblems[1]!.guardianIndex).toBe(0);
    expect(body.blockingProblems.every((problem) => problem.message.length > 0)).toBe(true);
  });

  it('blocks a minor (on the approval day) with no guardian', async () => {
    const management = await caller(['management']);
    // Valid when stored as an adult form; the snapshot is then made a minor's without guardians.
    const row = await enrollment(adultForm());
    const formData = { ...(row.formData as Record<string, unknown>) };
    formData.athlete = { ...(formData.athlete as object), birthDate: '2012-05-05' };
    await db().update(enrollments).set({ formData }).where(eq(enrollments.id, row.id));

    const body = (await preview(row.id, management)).json<PreviewBody>();

    expect(body.athlete.minor).toBe(true);
    expect(body.blockingProblems).toEqual([
      expect.objectContaining({ code: 'minor_without_guardian', subject: 'athlete' }),
    ]);
  });

  it('answers 409 invalid_status for a decided enrollment, 404 for an unknown id, 400 for a bad id', async () => {
    const management = await caller(['management']);
    const rejected = await enrollment(adultForm(), 'rejected');
    expect((await preview(rejected.id, management)).json()).toMatchObject({
      error: { code: 'invalid_status' },
    });
    expect((await preview(MISSING_ID, management)).statusCode).toBe(404);
    expect((await preview('nope', management)).statusCode).toBe(400);
  });
});

describe('POST /api/enrollments/:id/approve', () => {
  it('creates the athlete, three people, two links (first primary) and two invites for a minor with two new guardians', async () => {
    const management = await caller(['management']);
    const form = minorWithTwoGuardians();
    const row = await enrollment(form, 'in_review');

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(200);
    const body = response.json<ApprovalBody>();
    expect(body.enrollment).toMatchObject({
      id: row.id,
      status: 'approved',
      reviewedBy: management.userId,
      reviewedAt: ENROLLMENT_TEST_NOW.toISOString(),
    });

    const [stored] = await db().select().from(enrollments).where(eq(enrollments.id, row.id));
    expect(stored).toMatchObject({
      status: 'approved',
      athleteId: body.athleteId,
      reviewedBy: management.userId,
    });

    const [athlete] = await db().select().from(athletes).where(eq(athletes.id, body.athleteId));
    expect(athlete).toMatchObject({
      registrationNumber: body.registrationNumber,
      schoolName: 'Escola Estadual',
      schoolGrade: '3º ano',
      bloodType: 'O+',
      allergies: TRACKED_ALLERGY,
      medicalNotes: TRACKED_NOTES,
      emergencyContactName: 'Ana Pereira',
      emergencyContactPhone: '64977776666',
      shirtSize: 'M',
      shortsSize: 'M',
      shoeSize: 42,
      imageConsent: true,
      imageConsentAt: ENROLLMENT_TEST_NOW,
      status: 'active',
      enrolledAt: TODAY,
    });

    const [athletePerson] = await personByCpf(form.athlete.cpf);
    expect(athletePerson).toMatchObject({
      id: athlete!.personId,
      fullName: 'Maria Souza',
      birthDate: '2014-12-31',
      sex: 'male',
      phone: '64988881111',
      addressZip: '75901000',
      addressCity: 'Rio Verde',
      addressState: 'GO',
    });
    const [mother] = await personByCpf(form.guardians[0]!.cpf as string);
    const [father] = await personByCpf(form.guardians[1]!.cpf as string);
    expect(mother).toMatchObject({ fullName: 'Carla Souza', phone: '64999990000' });
    expect(father).toMatchObject({ fullName: 'Paulo Souza' });

    const links = await db()
      .select()
      .from(athleteGuardians)
      .where(eq(athleteGuardians.athleteId, body.athleteId))
      .orderBy(asc(athleteGuardians.relationship));
    expect(links.map((link) => [link.guardianPersonId, link.relationship, link.isPrimary])).toEqual(
      [
        // Postgres sorts an enum in declaration order: mother before father.
        [mother!.id, 'mother', true],
        [father!.id, 'father', false],
      ],
    );

    expect(
      await db()
        .select({
          modalityId: athleteModalities.modalityId,
          startedAt: athleteModalities.startedAt,
        })
        .from(athleteModalities)
        .where(eq(athleteModalities.athleteId, body.athleteId)),
    ).toEqual([{ modalityId: sprintId, startedAt: TODAY }]);

    const [socioeconomic] = await db()
      .select()
      .from(athleteSocioeconomic)
      .where(eq(athleteSocioeconomic.athleteId, body.athleteId));
    expect(socioeconomic).toMatchObject({
      familyIncomeRange: TRACKED_INCOME,
      householdSize: 4,
      schoolType: 'public',
      socialProgram: false,
    });

    for (const [guardian, person] of [
      [form.guardians[0]!, mother!],
      [form.guardians[1]!, father!],
    ] as const) {
      const [login] = await db().select().from(users).where(eq(users.personId, person.id));
      expect(login).toMatchObject({ email: guardian.email, status: 'invited', passwordHash: null });
      const mails = await outboxTo(guardian.email as string);
      expect(mails).toHaveLength(1);
      expect(mails[0]!.template).toBe('invite');
    }
    expect(await db().select().from(users).where(eq(users.personId, athletePerson!.id))).toEqual(
      [],
    );
  });

  it('audits every step in the same transaction, health and socioeconomic by field name only', async () => {
    const management = await caller(['management']);
    const form = minorWithTwoGuardians();
    const row = await enrollment(form);

    const body = (await approve(row.id, management)).json<ApprovalBody>();

    const [athlete] = await db().select().from(athletes).where(eq(athletes.id, body.athleteId));
    const links = await db()
      .select()
      .from(athleteGuardians)
      .where(eq(athleteGuardians.athleteId, body.athleteId));
    const personIds = [athlete!.personId, ...links.map((link) => link.guardianPersonId)];
    const logins = await db().select().from(users).where(inArray(users.personId, personIds));
    const entityIds = [row.id, body.athleteId, ...personIds, ...logins.map((login) => login.id)];
    const entries = await db()
      .select()
      .from(auditLogs)
      .where(inArray(auditLogs.entityId, entityIds))
      .orderBy(asc(auditLogs.id));

    expect(entries.every((entry) => entry.actorUserId === management.userId)).toBe(true);
    expect(entries.map((entry) => entry.action).sort()).toEqual(
      [
        'athlete.create',
        'enrollment.approve',
        'guardian.link',
        'guardian.link',
        'person.create',
        'person.create',
        'person.create',
        'user.invite',
        'user.invite',
      ].sort(),
    );
    // Guardian links are their own audit entity, keyed by the athlete (as the guardians routes).
    for (const entry of entries.filter((row) => row.action === 'guardian.link')) {
      expect(entry).toMatchObject({ entity: 'athlete_guardian', entityId: body.athleteId });
    }
    const created = entries.find((entry) => entry.action === 'athlete.create')!;
    const changes = created.changes as Record<string, unknown>;
    for (const field of [
      'bloodType',
      'allergies',
      'medicalNotes',
      'familyIncomeRange',
      'householdSize',
      'schoolType',
      'socialProgram',
    ]) {
      expect(changes[field]).toEqual({ redacted: true });
    }
    const text = JSON.stringify(entries);
    for (const tracked of [TRACKED_ALLERGY, TRACKED_NOTES, TRACKED_INCOME, 'O+']) {
      expect(text).not.toContain(tracked);
    }
    expect(entries.find((entry) => entry.action === 'enrollment.approve')!.changes).toMatchObject({
      status: { before: 'pending', after: 'approved' },
    });
  });

  it('links a guardian whose CPF matches an existing person, without duplicating or overwriting them', async () => {
    const management = await caller(['management']);
    const cpf = nextCpf();
    const [existing] = await db()
      .insert(people)
      .values({ fullName: 'Carla Souza Lima', cpf, phone: '64911112222' })
      .returning();
    const form = minorForm({ guardianCpf: cpf });
    const row = await enrollment(form);

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(200);
    const matches = await personByCpf(cpf);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      id: existing!.id,
      fullName: 'Carla Souza Lima',
      phone: '64911112222',
      contactEmail: null,
    });
    const [link] = await db()
      .select()
      .from(athleteGuardians)
      .where(eq(athleteGuardians.athleteId, response.json<ApprovalBody>().athleteId));
    expect(link).toMatchObject({ guardianPersonId: existing!.id, isPrimary: true });
    const personCreates = await db()
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entityId, existing!.id));
    expect(personCreates.map((entry) => entry.action)).not.toContain('person.create');
  });

  it('sends no new invite to a guardian who already has a login', async () => {
    const management = await caller(['management']);
    const existing = await createTestUser(db(), {
      email: uniqueEmail('com-login'),
      password: PASSWORD,
    });
    const cpf = nextCpf();
    await db().update(people).set({ cpf }).where(eq(people.id, existing.personId));
    const form = minorForm({ guardianCpf: cpf });
    form.guardians[0]!.email = uniqueEmail('outro-email-do-form');
    const row = await enrollment(form);
    const before = await databaseState();

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(200);
    const after = await databaseState();
    expect(after.users).toBe(before.users);
    expect(after.outbox).toBe(before.outbox);
    expect(await outboxTo(existing.email)).toEqual([]);
    expect(await outboxTo(form.guardians[0]!.email as string)).toEqual([]);
  });

  it('answers 409 email_conflict when an email is used by another person’s login, and writes nothing', async () => {
    const management = await caller(['management']);
    const someoneElse = await createTestUser(db(), { email: uniqueEmail('dona-do-email') });
    const form = minorForm();
    form.guardians[0]!.email = someoneElse.email;
    const row = await enrollment(form);
    const before = await databaseState();

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'email_conflict' } });
    expect(await databaseState()).toEqual(before);
  });

  it('answers 409 email_conflict when two guardians in the form share one email, saying the form repeats it', async () => {
    const management = await caller(['management']);
    const form = minorWithTwoGuardians();
    form.guardians[1]!.email = form.guardians[0]!.email;
    const row = await enrollment(form);
    const before = await databaseState();

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(409);
    const { error } = response.json<{ error: { code: string; message: string } }>();
    expect(error.code).toBe('email_conflict');
    expect(error.message).toContain('repete');
    expect(error.message).not.toContain('login');
    expect(await databaseState()).toEqual(before);
  });

  it('plans no_email for a minor whose email equals a new guardian’s, and approves with one login', async () => {
    const management = await caller(['management']);
    const form = minorForm();
    form.athlete.email = form.guardians[0]!.email as string;
    const row = await enrollment(form);

    const previewResponse = await preview(row.id, management);
    const planned = previewResponse.json<PreviewBody>();
    expect(planned.athlete.login).toEqual({ outcome: 'no_email', email: null });
    expect(planned.guardians[0]!.login.outcome).toBe('will_invite');
    expect(planned.blockingProblems).toEqual([]);

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(200);
    const email = form.guardians[0]!.email as string;
    expect(await db().select().from(users).where(eq(users.email, email))).toHaveLength(1);
    expect(await outboxTo(email)).toHaveLength(1);
  });

  it('plans no_email for a minor whose email is a guardian’s existing login, without a false conflict', async () => {
    const management = await caller(['management']);
    const guardian = await createTestUser(db(), {
      email: uniqueEmail('mae-com-login'),
      password: PASSWORD,
    });
    const cpf = nextCpf();
    await db().update(people).set({ cpf }).where(eq(people.id, guardian.personId));
    const form = minorForm({ guardianCpf: cpf });
    form.guardians[0]!.email = guardian.email;
    form.athlete.email = guardian.email;
    const row = await enrollment(form);
    const before = await databaseState();

    const planned = (await preview(row.id, management)).json<PreviewBody>();
    expect(planned.athlete.login.outcome).toBe('no_email');
    expect(planned.guardians[0]!.login.outcome).toBe('has_login');
    expect(planned.blockingProblems).toEqual([]);

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(200);
    const after = await databaseState();
    expect(after.users).toBe(before.users);
    expect(after.outbox).toBe(before.outbox);
  });

  it('still answers email_conflict for a minor whose email is someone else’s login', async () => {
    const management = await caller(['management']);
    const someoneElse = await createTestUser(db(), { email: uniqueEmail('outra-pessoa') });
    const form = minorForm();
    form.athlete.email = someoneElse.email;
    const row = await enrollment(form);

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'email_conflict' } });
  });

  it('fills a matched person’s missing birth date and sex from the form, never overwriting stored values', async () => {
    const management = await caller(['management']);
    const cpf = nextCpf();
    const [guardian] = await db()
      .insert(people)
      .values({ fullName: 'Carla Souza', cpf, contactEmail: uniqueEmail('carla-adulta') })
      .returning();
    const [withSex] = await db()
      .insert(people)
      .values({ fullName: 'Paulo Antigo', cpf: nextCpf(), sex: 'female' })
      .returning();
    const [withBirth] = await db()
      .insert(people)
      .values({ fullName: 'Rita Antiga', cpf: nextCpf(), birthDate: '1990-01-01' })
      .returning();

    const adult = adultForm({ cpf });
    adult.athlete.birthDate = '1985-06-15';
    adult.athlete.sex = 'male';
    adult.athlete.email = guardian!.contactEmail as string;
    const adultRow = await enrollment(adult);
    expect((await approve(adultRow.id, management)).statusCode).toBe(200);
    expect((await personByCpf(cpf))[0]).toMatchObject({
      id: guardian!.id,
      birthDate: '1985-06-15',
      sex: 'male',
    });
    const [update] = await db()
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entityId, guardian!.id));
    expect(update).toMatchObject({ action: 'person.update', entity: 'person' });
    expect(update!.changes).toMatchObject({
      birthDate: { before: null, after: '1985-06-15' },
      sex: { before: null, after: 'male' },
    });

    const partial = adultForm({ cpf: withSex!.cpf as string });
    partial.athlete.birthDate = '1980-02-02';
    partial.athlete.sex = 'male';
    expect((await approve((await enrollment(partial)).id, management)).statusCode).toBe(200);
    expect((await personByCpf(withSex!.cpf as string))[0]).toMatchObject({
      birthDate: '1980-02-02',
      sex: 'female',
    });

    const other = adultForm({ cpf: withBirth!.cpf as string });
    other.athlete.birthDate = '1970-03-03';
    other.athlete.sex = 'female';
    expect((await approve((await enrollment(other)).id, management)).statusCode).toBe(200);
    expect((await personByCpf(withBirth!.cpf as string))[0]).toMatchObject({
      birthDate: '1990-01-01',
      sex: 'female',
    });
  });

  it('lets a guardian with no birth date enroll later as an adult athlete: the invite works and no minors-only type shows', async () => {
    const management = await caller(['management']);
    const guardianCpf = nextCpf();
    const first = minorForm({ guardianCpf });
    expect((await approve((await enrollment(first)).id, management)).statusCode).toBe(200);
    const [guardian] = await personByCpf(guardianCpf);
    expect(guardian!.birthDate).toBeNull();

    const adult = adultForm({ cpf: guardianCpf });
    adult.athlete.email = guardian!.contactEmail as string;
    const response = await approve((await enrollment(adult)).id, management);
    expect(response.statusCode).toBe(200);
    const { athleteId } = response.json<ApprovalBody>();

    const invite = await app.inject({
      method: 'POST',
      url: `/api/athletes/${athleteId}/invite`,
      remoteAddress: '10.127.0.1',
      headers: { origin: TEST_APP_URL, cookie: `${COOKIE}=${management.cookie}` },
    });
    expect(invite.statusCode).toBe(200);
    const folder = await call('GET', `/api/athletes/${athleteId}/documents`, management);
    const body = folder.json<{
      minor: boolean;
      types: { documentType: { minorsOnly: boolean } }[];
    }>();
    expect(body.minor).toBe(false);
    expect(body.types.some((type) => type.documentType.minorsOnly)).toBe(false);
  });

  it('answers 409 already_athlete when the athlete CPF already has an athlete record, and writes nothing', async () => {
    const management = await caller(['management']);
    const cpf = nextCpf();
    const [person] = await db()
      .insert(people)
      .values({ fullName: 'Atleta Antigo', cpf })
      .returning();
    await db()
      .insert(athletes)
      .values({ personId: person!.id, registrationNumber: 70_000 + counter++, enrolledAt: TODAY });
    const row = await enrollment(adultForm({ cpf }));
    const before = await databaseState();

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'already_athlete' } });
    expect(await databaseState()).toEqual(before);
  });

  it('answers 409 minor_without_guardian and writes nothing', async () => {
    const management = await caller(['management']);
    const row = await enrollment(adultForm());
    const formData = { ...(row.formData as Record<string, unknown>) };
    formData.athlete = { ...(formData.athlete as object), birthDate: '2012-05-05' };
    await db().update(enrollments).set({ formData }).where(eq(enrollments.id, row.id));
    const before = await databaseState();

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'minor_without_guardian' } });
    expect(await databaseState()).toEqual(before);
  });

  it('invites an adult athlete who gave an email', async () => {
    const admin = await caller(['admin']);
    const form = adultForm();
    form.athlete.email = uniqueEmail('atleta-adulto');
    const row = await enrollment(form);

    const response = await approve(row.id, admin);

    expect(response.statusCode).toBe(200);
    const [athlete] = await db()
      .select()
      .from(athletes)
      .where(eq(athletes.id, response.json<ApprovalBody>().athleteId));
    const [login] = await db().select().from(users).where(eq(users.personId, athlete!.personId));
    expect(login).toMatchObject({ email: form.athlete.email, status: 'invited' });
    expect(await outboxTo(form.athlete.email)).toHaveLength(1);
  });

  it('answers 409 invalid_status for an approved or rejected enrollment', async () => {
    const management = await caller(['management']);
    for (const status of ['approved', 'rejected'] as const) {
      const row = await enrollment(adultForm(), status);
      const before = await databaseState();
      const response = await approve(row.id, management);
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ error: { code: 'invalid_status' } });
      expect(await databaseState()).toEqual(before);
    }
  });

  it('answers 404 for an unknown id and 400 for an id that is not a uuid', async () => {
    const management = await caller(['management']);
    expect((await approve(MISSING_ID, management)).statusCode).toBe(404);
    expect((await approve('nope', management)).statusCode).toBe(400);
  });

  it('lets exactly one of two simultaneous approvals succeed', async () => {
    const first = await caller(['management']);
    const second = await caller(['admin']);
    const form = minorWithTwoGuardians();
    const row = await enrollment(form);

    const responses = await Promise.all([approve(row.id, first), approve(row.id, second)]);

    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const refused = responses.find((response) => response.statusCode === 409)!;
    expect(refused.json()).toMatchObject({ error: { code: 'invalid_status' } });
    expect(await personByCpf(form.athlete.cpf)).toHaveLength(1);
    const [{ n }] = (await db()
      .select({ n: count() })
      .from(athletes)
      .innerJoin(people, eq(people.id, athletes.personId))
      .where(eq(people.cpf, digits(form.athlete.cpf)))) as [{ n: number }];
    expect(n).toBe(1);
    expect(await outboxTo(form.guardians[0]!.email as string)).toHaveLength(1);
  });

  it('lets two simultaneous approvals that share a new guardian create that guardian once', async () => {
    const management = await caller(['management']);
    const guardianCpf = nextCpf();
    const a = minorForm({ guardianCpf });
    const b = minorForm({ guardianCpf });
    a.guardians[0]!.email = uniqueEmail('mae-dos-dois');
    b.guardians[0]!.email = a.guardians[0]!.email;
    const [first, second] = [await enrollment(a), await enrollment(b)];

    const responses = await Promise.all([
      approve(first.id, management),
      approve(second.id, management),
    ]);

    expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);
    const [guardian] = await personByCpf(guardianCpf);
    expect(await personByCpf(guardianCpf)).toHaveLength(1);
    const links = await db()
      .select()
      .from(athleteGuardians)
      .where(eq(athleteGuardians.guardianPersonId, guardian!.id));
    expect(links).toHaveLength(2);
    expect(await outboxTo(a.guardians[0]!.email as string)).toHaveLength(1);
  });

  it('moves the enrollment files into the athlete folder as version 1 and audits each as document.upload', async () => {
    const management = await caller(['management']);
    const form = minorForm();
    const row = await submittedWithFiles(form, [
      { typeId: identityTypeId, content: fixtures.pdf(10) },
      { typeId: residenceTypeId, content: fixtures.png() },
    ]);
    const links = await db()
      .select()
      .from(enrollmentFiles)
      .where(eq(enrollmentFiles.enrollmentId, row.id));

    const previewBody = (await preview(row.id, management)).json<PreviewBody>();
    expect(previewBody.documents).toHaveLength(2);
    expect(previewBody.documents.every((document) => document.version === 1)).toBe(true);

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(200);
    const { athleteId } = response.json<ApprovalBody>();
    const documents = await db()
      .select()
      .from(athleteDocuments)
      .where(eq(athleteDocuments.athleteId, athleteId));
    expect(
      documents
        .map((document) => ({
          fileId: document.fileId,
          documentTypeId: document.documentTypeId,
          version: document.version,
          status: document.status,
          enrollmentId: document.enrollmentId,
          uploadedBy: document.uploadedBy,
        }))
        .sort((x, y) => x.fileId.localeCompare(y.fileId)),
    ).toEqual(
      links
        .map((link) => ({
          fileId: link.fileId,
          documentTypeId: link.documentTypeId,
          version: 1,
          status: 'pending',
          enrollmentId: row.id,
          uploadedBy: null,
        }))
        .sort((x, y) => x.fileId.localeCompare(y.fileId)),
    );
    // The enrollment keeps its links: its files stay downloadable from the queue.
    expect(
      await db().select().from(enrollmentFiles).where(eq(enrollmentFiles.enrollmentId, row.id)),
    ).toHaveLength(2);
    const uploads = await db()
      .select()
      .from(auditLogs)
      .where(
        inArray(
          auditLogs.entityId,
          documents.map((document) => document.id),
        ),
      );
    expect(uploads.map((entry) => [entry.action, entry.actorUserId])).toEqual([
      ['document.upload', management.userId],
      ['document.upload', management.userId],
    ]);
  });

  it('numbers two files of the same type as versions 1 and 2, as the preview showed', async () => {
    const management = await caller(['management']);
    const row = await submittedWithFiles(minorForm(), [
      { typeId: identityTypeId, content: fixtures.pdf(1) },
      { typeId: identityTypeId, content: fixtures.pdf(2) },
    ]);
    const shown = (await preview(row.id, management)).json<PreviewBody>().documents;
    expect(shown.map((document) => document.version)).toEqual([1, 2]);

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(200);
    const documents = await db()
      .select()
      .from(athleteDocuments)
      .where(eq(athleteDocuments.athleteId, response.json<ApprovalBody>().athleteId))
      .orderBy(asc(athleteDocuments.version));
    expect(documents.map((document) => [document.version, document.fileId])).toEqual(
      shown.map((document) => [document.version, document.fileId]),
    );
  });
});

describe('a matched person without a login (M4-D22)', () => {
  /** A stored person with this CPF and contact email, and no login. */
  async function storedGuardian(contactEmail: string | null) {
    const cpf = nextCpf();
    const [person] = await db()
      .insert(people)
      .values({ fullName: 'Carla Souza', cpf, contactEmail })
      .returning();
    return { cpf, person: person! };
  }

  async function userInvitesFor(email: string) {
    const entries = await db().select().from(auditLogs).where(eq(auditLogs.action, 'user.invite'));
    return entries.filter((entry) => JSON.stringify(entry.changes).includes(email));
  }

  it('previews email_unverified when the form email differs from the stored one, or none is stored', async () => {
    const management = await caller(['management']);
    for (const stored of [uniqueEmail('guardada'), null]) {
      const { cpf, person } = await storedGuardian(stored);
      const form = minorForm({ guardianCpf: cpf });
      const row = await enrollment(form);

      const body = (await preview(row.id, management)).json<PreviewBody>();

      expect(body.guardians[0]).toMatchObject({
        match: 'existing',
        personId: person.id,
        login: { outcome: 'email_unverified', email: form.guardians[0]!.email },
      });
      expect(body.blockingProblems).toEqual([]);
    }
  });

  it('approves without creating a login, an invite or a user.invite entry for that person', async () => {
    const management = await caller(['management']);
    const { cpf, person } = await storedGuardian(uniqueEmail('guardada'));
    const form = minorForm({ guardianCpf: cpf });
    const typed = form.guardians[0]!.email as string;
    const row = await enrollment(form);

    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(200);
    expect(await db().select().from(users).where(eq(users.personId, person.id))).toEqual([]);
    expect(await outboxTo(typed)).toEqual([]);
    expect(await userInvitesFor(typed)).toEqual([]);
    const [link] = await db()
      .select()
      .from(athleteGuardians)
      .where(eq(athleteGuardians.athleteId, response.json<ApprovalBody>().athleteId));
    expect(link).toMatchObject({ guardianPersonId: person.id, isPrimary: true });
  });

  it('still invites when the form email equals the stored one apart from case and spaces', async () => {
    const management = await caller(['management']);
    const email = uniqueEmail('igual');
    const { cpf, person } = await storedGuardian(`  ${email.toUpperCase()} `);
    const form = minorForm({ guardianCpf: cpf });
    form.guardians[0]!.email = email;
    const row = await enrollment(form);

    expect((await preview(row.id, management)).json<PreviewBody>().guardians[0]!.login).toEqual({
      outcome: 'will_invite',
      email,
    });
    const response = await approve(row.id, management);

    expect(response.statusCode).toBe(200);
    const [login] = await db().select().from(users).where(eq(users.personId, person.id));
    expect(login).toMatchObject({ email, status: 'invited' });
    expect(await outboxTo(email)).toHaveLength(1);
    expect(await userInvitesFor(email)).toHaveLength(1);
  });

  it('reads and approves a pre-existing enrollment stored with legacy consent fields', async () => {
    const management = await caller(['management']);
    const base = minorForm();
    const legacySnapshot: Record<string, unknown> = {
      ...base,
      athlete: {
        ...base.athlete,
        cpf: base.athlete.cpf.replace(/\D/g, ''),
        phone: base.athlete.phone.replace(/\D/g, ''),
        email: undefined,
      },
      address: { ...base.address, zip: base.address.zip.replace(/\D/g, '') },
      guardians: base.guardians.map((g) => ({
        ...g,
        cpf: (g.cpf as string).replace(/\D/g, ''),
        phone: (g.phone as string).replace(/\D/g, ''),
      })),
      imageConsent: false,
      dataConsent: true,
    };
    delete legacySnapshot.agreementAccepted;
    const [row] = await db()
      .insert(enrollments)
      .values({
        protocol: `INS-2026-${String(9000 + counter++)}`,
        status: 'pending',
        formData: legacySnapshot,
        submittedAt: ENROLLMENT_TEST_NOW,
      })
      .returning();

    const detailResponse = await call('GET', `/api/enrollments/${row!.id}`, management);
    expect(detailResponse.statusCode).toBe(200);
    expect(detailResponse.json<{ formData: Record<string, unknown> }>().formData).toMatchObject({
      imageConsent: false,
      dataConsent: true,
    });

    const approveResponse = await approve(row!.id, management);
    expect(approveResponse.statusCode).toBe(200);
    const { athleteId } = approveResponse.json<ApprovalBody>();
    const [athlete] = await db().select().from(athletes).where(eq(athletes.id, athleteId));
    expect(athlete).toMatchObject({
      imageConsent: false,
      imageConsentAt: null,
    });
  });

  it('preserves legacy imageConsent refusal when staff edits an enrollment before approval', async () => {
    const management = await caller(['management']);
    const base = minorForm();
    const legacySnapshot: Record<string, unknown> = {
      ...base,
      athlete: {
        ...base.athlete,
        cpf: base.athlete.cpf.replace(/\D/g, ''),
        phone: base.athlete.phone.replace(/\D/g, ''),
        email: undefined,
      },
      address: { ...base.address, zip: base.address.zip.replace(/\D/g, '') },
      guardians: base.guardians.map((g) => ({
        ...g,
        cpf: (g.cpf as string).replace(/\D/g, ''),
        phone: (g.phone as string).replace(/\D/g, ''),
      })),
      imageConsent: false,
      dataConsent: true,
    };
    delete legacySnapshot.agreementAccepted;
    const [row] = await db()
      .insert(enrollments)
      .values({
        protocol: `INS-2026-${String(9000 + counter++)}`,
        status: 'pending',
        formData: legacySnapshot,
        submittedAt: ENROLLMENT_TEST_NOW,
      })
      .returning();

    const edited = await call('PATCH', `/api/enrollments/${row!.id}`, management, {
      ...base,
      athlete: { ...base.athlete, fullName: 'Maria de Souza' },
      agreementAccepted: true,
    });
    expect(edited.statusCode).toBe(200);
    const editedFormData = edited.json<{ formData: Record<string, unknown> }>().formData;
    expect(editedFormData).toMatchObject({
      imageConsent: false,
      dataConsent: true,
    });
    expect(editedFormData).not.toHaveProperty('agreementAccepted');

    const [updateAudit] = await db()
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entityId, row!.id));
    expect(updateAudit).toMatchObject({ action: 'enrollment.update' });
    // `after` is built from the saved `nextForm` (with legacy consent kept), so only the edited
    // field appears in the audit diff — no spurious consent or agreementAccepted changes.
    expect(updateAudit?.changes).toEqual({
      'athlete.fullName': { before: base.athlete.fullName, after: 'Maria de Souza' },
    });

    const approveResponse = await approve(row!.id, management);
    expect(approveResponse.statusCode).toBe(200);
    const { athleteId } = approveResponse.json<ApprovalBody>();
    const [athlete] = await db().select().from(athletes).where(eq(athletes.id, athleteId));
    expect(athlete).toMatchObject({
      imageConsent: false,
      imageConsentAt: null,
    });
  });

  it('keeps agreementAccepted and approves with imageConsent true after staff edits a new-style enrollment', async () => {
    const management = await caller(['management']);
    const base = minorForm();
    const row = await enrollment(base);

    const edited = await call('PATCH', `/api/enrollments/${row.id}`, management, {
      ...base,
      athlete: { ...base.athlete, fullName: 'Maria de Souza' },
      agreementAccepted: true,
    });
    expect(edited.statusCode).toBe(200);
    const editedFormData = edited.json<{ formData: Record<string, unknown> }>().formData;
    expect(editedFormData).toMatchObject({ agreementAccepted: true });
    expect(editedFormData).not.toHaveProperty('imageConsent');
    expect(editedFormData).not.toHaveProperty('dataConsent');

    const approveResponse = await approve(row.id, management);
    expect(approveResponse.statusCode).toBe(200);
    const { athleteId } = approveResponse.json<ApprovalBody>();
    const [athlete] = await db().select().from(athletes).where(eq(athletes.id, athleteId));
    expect(athlete).toMatchObject({
      imageConsent: true,
      imageConsentAt: ENROLLMENT_TEST_NOW,
    });
  });
});

describe('access to the approval routes', () => {
  it('answers 401 without a session and changes nothing', async () => {
    const row = await enrollment(minorForm());
    const before = await databaseState();
    expect((await preview(row.id, null)).statusCode).toBe(401);
    expect((await approve(row.id, null)).statusCode).toBe(401);
    expect(await databaseState()).toEqual(before);
  });

  for (const [label, roles] of [
    ['coach', ['coach']],
    ['user with no role', []],
  ] as const) {
    it(`answers 403 to a ${label} and changes nothing`, async () => {
      const who = await caller([...roles]);
      const row = await enrollment(minorWithTwoGuardians());
      const before = await databaseState();

      const previewed = await preview(row.id, who);
      const approved = await approve(row.id, who);

      expect(previewed.statusCode).toBe(403);
      expect(approved.statusCode).toBe(403);
      expect(approved.json()).toMatchObject({ error: { code: 'forbidden' } });
      expect(await databaseState()).toEqual(before);
    });
  }
});

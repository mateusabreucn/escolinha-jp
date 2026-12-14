import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StoredRole } from '@escolinha/shared';
import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adultForm,
  ENROLLMENT_TEST_NOW,
  minorForm,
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
  athleteGuardians,
  athletes,
  auditLogs,
  documentTypes,
  enrollmentFiles,
  enrollments,
  modalities,
  people,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';
import { seedCatalogDefaults } from '../catalogs/catalogs.seed.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const FILE_CSP =
  "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'";
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
let identityTypeId: string;

const db = () => connection.db;

let ipCounter = 1;
const nextIp = () => `10.125.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  await seedCatalogDefaults(connection.db);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-enrollment-queue-'));
  app = await buildApp({
    config: testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir }),
    db: connection.db,
    now: () => ENROLLMENT_TEST_NOW,
  });
  const [identity] = await db()
    .select()
    .from(documentTypes)
    .where(eq(documentTypes.code, 'athlete_identity'));
  identityTypeId = identity!.id;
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
async function caller(roles: StoredRole[]): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `inscricoes-${counter++}@example.org`,
    password: PASSWORD,
    roles,
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, personId: user.personId, cookie: session.token };
}

async function athleteCaller(): Promise<Caller> {
  const who = await caller([]);
  await db()
    .insert(athletes)
    .values({
      personId: who.personId,
      registrationNumber: 5000 + counter++,
      enrolledAt: '2026-02-01',
    });
  return who;
}

async function guardianCaller(): Promise<Caller> {
  const who = await caller([]);
  const [child] = await db().insert(people).values({ fullName: 'Filho' }).returning();
  const [athlete] = await db()
    .insert(athletes)
    .values({ personId: child!.id, registrationNumber: 5000 + counter++, enrolledAt: '2026-02-01' })
    .returning();
  await db()
    .insert(athleteGuardians)
    .values({ athleteId: athlete!.id, guardianPersonId: who.personId, relationship: 'mother' });
  return who;
}

type Method = 'GET' | 'POST' | 'PATCH';

function call(method: Method, url: string, who: Caller | null, payload?: unknown) {
  return app.inject({
    method,
    url,
    remoteAddress: '10.125.200.1',
    headers: {
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
    },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

/** Submits through the public route and returns the stored enrollment. */
async function submitted(
  form: unknown = adultForm(),
  documents: Buffer[] = [],
): Promise<typeof enrollments.$inferSelect> {
  const parts: FormPart[] = [{ name: 'snapshot', value: JSON.stringify(form) }];
  documents.forEach(() => parts.push({ name: 'documentTypeIds', value: identityTypeId }));
  documents.forEach((content, index) =>
    parts.push({ name: 'documents', filename: `doc-${index}.pdf`, content }),
  );
  const { payload, headers } = multipartForm(parts);
  const response = await app.inject({
    method: 'POST',
    url: '/api/public/enrollments',
    remoteAddress: nextIp(),
    headers: { ...headers, origin: TEST_APP_URL },
    payload,
  });
  expect(response.statusCode).toBe(201);
  const { protocol } = response.json<{ protocol: string }>();
  const [row] = await db().select().from(enrollments).where(eq(enrollments.protocol, protocol));
  return row!;
}

async function enrollmentRow(id: string) {
  const [row] = await db().select().from(enrollments).where(eq(enrollments.id, id));
  return row!;
}

async function auditOf(id: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.entityId, id))
    .orderBy(asc(auditLogs.createdAt));
}

/** The whole enrollments table and the audit log, to prove a refused call changed nothing. */
async function databaseState() {
  return {
    enrollments: await db().select().from(enrollments).orderBy(asc(enrollments.id)),
    audit: (await db().select({ id: auditLogs.id }).from(auditLogs)).length,
  };
}

interface ListBody {
  enrollments: {
    id: string;
    protocol: string;
    status: string;
    athleteName: string;
    possibleDuplicate: boolean;
    modalityIds: string[];
    [field: string]: unknown;
  }[];
  page: number;
  pageSize: number;
  total: number;
}

describe('GET /api/enrollments (the queue)', () => {
  it('lists every enrollment newest first, with paging, for management and admin', async () => {
    const management = await caller(['management']);
    const admin = await caller(['admin']);
    const first = await submitted(adultForm({ fullName: 'Primeiro Paginado' }));
    const second = await submitted(adultForm({ fullName: 'Segundo Paginado' }));

    const response = await call('GET', '/api/enrollments?search=Paginado', management);
    expect(response.statusCode).toBe(200);
    const body = response.json<ListBody>();
    expect(body.total).toBe(2);
    expect(body.enrollments.map((row) => row.id)).toEqual([second.id, first.id]);
    expect(body.enrollments[0]).toMatchObject({
      protocol: second.protocol,
      status: 'pending',
      athleteName: 'Segundo Paginado',
      possibleDuplicate: false,
      submittedAt: ENROLLMENT_TEST_NOW.toISOString(),
    });

    const paged = await call('GET', '/api/enrollments?search=Paginado&pageSize=1&page=2', admin);
    expect(paged.statusCode).toBe(200);
    expect(paged.json<ListBody>()).toMatchObject({ page: 2, pageSize: 1, total: 2 });
    expect(paged.json<ListBody>().enrollments.map((row) => row.id)).toEqual([first.id]);
  });

  it('carries no health, socioeconomic or full snapshot field in the list', async () => {
    const management = await caller(['management']);
    await submitted(adultForm({ fullName: 'Sem Dados Sensíveis' }));

    const response = await call('GET', '/api/enrollments?search=Sensíveis', management);
    const row = response.json<ListBody>().enrollments[0]!;
    expect(Object.keys(row).sort()).toEqual([
      'athleteName',
      'id',
      'modalityIds',
      'possibleDuplicate',
      'protocol',
      'status',
      'submittedAt',
    ]);
    for (const tracked of [TRACKED_ALLERGY, TRACKED_NOTES, TRACKED_INCOME]) {
      expect(response.body).not.toContain(tracked);
    }
  });

  it("carries each row's modality ids from the snapshot, in the order submitted", async () => {
    const management = await caller(['management']);
    const catalog = await db().select({ id: modalities.id }).from(modalities).limit(2);
    const ids = catalog.map((modality) => modality.id);
    await submitted(adultForm({ fullName: 'Com Modalidades', modalityIds: ids }));
    await submitted(adultForm({ fullName: 'Sem Modalidades Listadas' }));

    const response = await call('GET', '/api/enrollments?search=Modalidades', management);

    const rows = response.json<ListBody>().enrollments;
    expect(rows.find((row) => row.athleteName === 'Com Modalidades')?.modalityIds).toEqual(ids);
    expect(rows.find((row) => row.athleteName === 'Sem Modalidades Listadas')?.modalityIds).toEqual(
      [],
    );
  });

  it('filters by status and searches by name, CPF (typed with punctuation) and protocol', async () => {
    const management = await caller(['management']);
    const cpf = nextCpf();
    const target = await submitted(adultForm({ fullName: 'Zélia Buscável', cpf }));
    const other = await submitted(adultForm({ fullName: 'Outra Pessoa' }));
    await call('POST', `/api/enrollments/${other.id}/start-review`, management);

    const ids = async (query: string) =>
      (await call('GET', `/api/enrollments?${query}`, management))
        .json<ListBody>()
        .enrollments.map((row) => row.id);

    expect(await ids('search=z%C3%A9lia%20busc')).toEqual([target.id]);
    expect(await ids(`search=${encodeURIComponent(punctuated(cpf))}`)).toEqual([target.id]);
    expect(await ids(`search=${cpf.slice(3)}`)).toEqual([target.id]);
    expect(await ids(`search=${target.protocol}`)).toEqual([target.id]);
    expect(await ids('status=in_review')).toContain(other.id);
    expect(await ids('status=in_review')).not.toContain(target.id);
    expect(await ids('search=100%25')).toEqual([]);
  });

  it('flags a possible duplicate for a repeated athlete CPF and for a CPF of an existing person', async () => {
    const management = await caller(['management']);
    const repeated = nextCpf();
    const known = nextCpf();
    await db().insert(people).values({ fullName: 'Já Cadastrada', cpf: known });
    const a = await submitted(adultForm({ fullName: 'Dup Repetida A', cpf: repeated }));
    const b = await submitted(adultForm({ fullName: 'Dup Repetida B', cpf: repeated }));
    const c = await submitted(adultForm({ fullName: 'Dup Conhecida', cpf: known }));
    const d = await submitted(adultForm({ fullName: 'Dup Nenhuma' }));

    const rows = (
      await call('GET', '/api/enrollments?search=Dup&pageSize=100', management)
    ).json<ListBody>().enrollments;
    const flag = (id: string) => rows.find((row) => row.id === id)?.possibleDuplicate;
    expect(flag(a.id)).toBe(true);
    expect(flag(b.id)).toBe(true);
    expect(flag(c.id)).toBe(true);
    expect(flag(d.id)).toBe(false);
  });

  it('does not flag a CPF whose only other enrollment is closed', async () => {
    const management = await caller(['management']);
    const cpf = nextCpf();
    const closed = await submitted(adultForm({ fullName: 'Fechada Anterior', cpf }));
    await call('POST', `/api/enrollments/${closed.id}/reject`, management, { reason: 'Duplicada' });
    const open = await submitted(adultForm({ fullName: 'Fechada Nova', cpf }));

    const rows = (await call('GET', '/api/enrollments?search=Fechada', management)).json<ListBody>()
      .enrollments;
    expect(rows.find((row) => row.id === open.id)?.possibleDuplicate).toBe(false);
  });

  it('refuses an invalid query with 400', async () => {
    const management = await caller(['management']);
    for (const query of ['status=approved_now', 'page=0', 'pageSize=101', 'search=a%00b']) {
      expect((await call('GET', `/api/enrollments?${query}`, management)).statusCode).toBe(400);
    }
  });
});

describe('GET /api/enrollments/:id', () => {
  it('returns the full snapshot, the review data and the files to management', async () => {
    const management = await caller(['management']);
    const form = minorForm();
    const row = await submitted(form, [fixtures.pdf(10)]);

    const response = await call('GET', `/api/enrollments/${row.id}`, management);

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      formData: { athlete: { cpf: string }; health: { allergies: string } };
      files: Record<string, unknown>[];
      [field: string]: unknown;
    }>();
    expect(body).toMatchObject({
      id: row.id,
      protocol: row.protocol,
      status: 'pending',
      submittedAt: ENROLLMENT_TEST_NOW.toISOString(),
      reviewedAt: null,
      rejectionReason: null,
      possibleDuplicate: false,
    });
    expect(body.formData.athlete.cpf).toBe(form.athlete.cpf.replace(/\D/g, ''));
    expect(body.formData.health.allergies).toBe(TRACKED_ALLERGY);
    const [link] = await db()
      .select()
      .from(enrollmentFiles)
      .where(eq(enrollmentFiles.enrollmentId, row.id));
    expect(body.files).toEqual([
      {
        id: link!.fileId,
        documentTypeId: identityTypeId,
        documentTypeName: 'Documento de identidade do atleta',
        originalName: 'doc-0.pdf',
        mimeType: 'application/pdf',
        sizeBytes: fixtures.pdf(10).length,
      },
    ]);
    expect(body).not.toHaveProperty('submittedIp');
  });

  it('has athleteId null while the enrollment is not approved', async () => {
    const management = await caller(['management']);
    const row = await submitted();

    const response = await call('GET', `/api/enrollments/${row.id}`, management);

    expect(response.json<{ athleteId: string | null }>().athleteId).toBeNull();
  });

  it("has the created athlete's id once approved, read back from the enrollment row", async () => {
    const management = await caller(['management']);
    const row = await submitted(adultForm({ fullName: 'Aprovado Com Perfil' }));
    expect(
      (await call('POST', `/api/enrollments/${row.id}/start-review`, management)).statusCode,
    ).toBe(200);
    const approval = await call('POST', `/api/enrollments/${row.id}/approve`, management);
    expect(approval.statusCode).toBe(200);
    const { athleteId } = approval.json<{ athleteId: string }>();

    const response = await call('GET', `/api/enrollments/${row.id}`, management);

    expect(response.statusCode).toBe(200);
    expect(response.json<{ athleteId: string | null }>().athleteId).toBe(athleteId);
    expect(approval.json<{ enrollment: { athleteId: string | null } }>().enrollment.athleteId).toBe(
      athleteId,
    );
  });

  it('tells browsers and proxies not to store the snapshot (Cache-Control: no-store)', async () => {
    const management = await caller(['management']);
    const row = await submitted();

    const detail = await call('GET', `/api/enrollments/${row.id}`, management);
    const list = await call('GET', '/api/enrollments', management);

    expect(detail.statusCode).toBe(200);
    expect(detail.headers['cache-control']).toBe('no-store');
    expect(list.headers['cache-control']).toBe('no-store');
  });

  it('answers 404 for an unknown id and 400 for an id that is not a uuid', async () => {
    const management = await caller(['management']);
    expect((await call('GET', `/api/enrollments/${MISSING_ID}`, management)).statusCode).toBe(404);
    expect((await call('GET', '/api/enrollments/abc', management)).statusCode).toBe(400);
  });
});

describe('PATCH /api/enrollments/:id', () => {
  it('replaces the snapshot while pending and audits field paths, health and socioeconomic by name only', async () => {
    const management = await caller(['management']);
    const form = adultForm({ fullName: 'Joao Pereria' });
    const row = await submitted(form);
    const fixed = {
      ...form,
      athlete: { ...form.athlete, fullName: 'João Pereira' },
      health: { ...form.health, allergies: 'Outra-alergia-rastreada' },
      socioeconomic: { ...form.socioeconomic, householdSize: 5 },
    };

    const response = await call('PATCH', `/api/enrollments/${row.id}`, management, fixed);

    expect(response.statusCode).toBe(200);
    expect(
      response.json<{ formData: { athlete: { fullName: string } } }>().formData.athlete.fullName,
    ).toBe('João Pereira');
    const stored = (await enrollmentRow(row.id)).formData as typeof fixed;
    expect(stored.athlete.fullName).toBe('João Pereira');
    expect(stored.health.allergies).toBe('Outra-alergia-rastreada');

    const audit = (await auditOf(row.id)).find((entry) => entry.action === 'enrollment.update');
    expect(audit).toMatchObject({ actorUserId: management.userId, entity: 'enrollments' });
    expect(audit!.changes).toEqual({
      'athlete.fullName': { before: 'Joao Pereria', after: 'João Pereira' },
      'health.allergies': { redacted: true },
      'socioeconomic.householdSize': { redacted: true },
    });
    const text = JSON.stringify(audit);
    for (const tracked of [TRACKED_ALLERGY, 'Outra-alergia-rastreada', TRACKED_INCOME]) {
      expect(text).not.toContain(tracked);
    }
  });

  it('accepts an edit while in review', async () => {
    const management = await caller(['management']);
    const form = adultForm();
    const row = await submitted(form);
    await call('POST', `/api/enrollments/${row.id}/start-review`, management);

    const response = await call('PATCH', `/api/enrollments/${row.id}`, management, {
      ...form,
      sizes: { ...form.sizes, shirt: 'G' },
    });
    expect(response.statusCode).toBe(200);
  });

  it('refuses an invalid snapshot with 400 and changes nothing', async () => {
    const management = await caller(['management']);
    const form = minorForm();
    const row = await submitted(form);
    const before = await databaseState();

    const response = await call('PATCH', `/api/enrollments/${row.id}`, management, {
      ...form,
      guardians: [],
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: {
        code: 'validation_failed',
        message: 'Dados inválidos. Revise os campos e tente novamente.',
      },
    });
    expect(await databaseState()).toEqual(before);
  });

  it('answers 409 invalid_status for a rejected enrollment and changes nothing', async () => {
    const management = await caller(['management']);
    const form = adultForm();
    const row = await submitted(form);
    await call('POST', `/api/enrollments/${row.id}/reject`, management, { reason: 'Desistiu' });
    const before = await databaseState();

    const response = await call('PATCH', `/api/enrollments/${row.id}`, management, form);

    expect(response.statusCode).toBe(409);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('invalid_status');
    expect(await databaseState()).toEqual(before);
  });

  it('answers 404 for an unknown id', async () => {
    const management = await caller(['management']);
    const response = await call('PATCH', `/api/enrollments/${MISSING_ID}`, management, adultForm());
    expect(response.statusCode).toBe(404);
  });
});

describe('POST /api/enrollments/:id/start-review', () => {
  it('moves pending to in_review, audits it, and answers 409 the second time', async () => {
    const management = await caller(['management']);
    const row = await submitted();

    const response = await call('POST', `/api/enrollments/${row.id}/start-review`, management);

    expect(response.statusCode).toBe(200);
    expect(response.json<{ status: string }>().status).toBe('in_review');
    expect((await enrollmentRow(row.id)).status).toBe('in_review');
    const audit = (await auditOf(row.id)).find(
      (entry) => entry.action === 'enrollment.start_review',
    );
    expect(audit).toMatchObject({
      actorUserId: management.userId,
      changes: { status: { before: 'pending', after: 'in_review' } },
    });

    const again = await call('POST', `/api/enrollments/${row.id}/start-review`, management);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({
      error: {
        code: 'invalid_status',
        message: 'Esta inscrição não está mais aguardando análise.',
      },
    });
  });

  it('answers 404 for an unknown id', async () => {
    const management = await caller(['management']);
    expect(
      (await call('POST', `/api/enrollments/${MISSING_ID}/start-review`, management)).statusCode,
    ).toBe(404);
  });
});

describe('POST /api/enrollments/:id/reject', () => {
  it('rejects from in_review with a reason, records who and when, and audits it', async () => {
    const management = await caller(['management']);
    const row = await submitted();
    await call('POST', `/api/enrollments/${row.id}/start-review`, management);

    const response = await call('POST', `/api/enrollments/${row.id}/reject`, management, {
      reason: '  Fora da faixa de idade atendida.  ',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'rejected',
      rejectionReason: 'Fora da faixa de idade atendida.',
    });
    const stored = await enrollmentRow(row.id);
    expect(stored).toMatchObject({ status: 'rejected', reviewedBy: management.userId });
    expect(stored.reviewedAt).not.toBeNull();
    const audit = (await auditOf(row.id)).find((entry) => entry.action === 'enrollment.reject');
    expect(audit).toMatchObject({
      actorUserId: management.userId,
      changes: {
        status: { before: 'in_review', after: 'rejected' },
        rejectionReason: { before: null, after: 'Fora da faixa de idade atendida.' },
      },
    });
  });

  it('rejects straight from pending', async () => {
    const management = await caller(['management']);
    const row = await submitted();
    const response = await call('POST', `/api/enrollments/${row.id}/reject`, management, {
      reason: 'Duplicada',
    });
    expect(response.statusCode).toBe(200);
  });

  it('refuses a missing, empty or longer than 500 characters reason and changes nothing', async () => {
    const management = await caller(['management']);
    const row = await submitted();
    const before = await databaseState();

    for (const body of [
      {},
      { reason: '   ' },
      { reason: 'x'.repeat(501) },
      { reason: 'a\u0000' },
    ]) {
      const response = await call('POST', `/api/enrollments/${row.id}/reject`, management, body);
      expect(response.statusCode).toBe(400);
    }
    expect(await databaseState()).toEqual(before);
    const ok = await call('POST', `/api/enrollments/${row.id}/reject`, management, {
      reason: 'x'.repeat(500),
    });
    expect(ok.statusCode).toBe(200);
  });

  it('answers 409 invalid_status for an enrollment already rejected', async () => {
    const management = await caller(['management']);
    const row = await submitted();
    await call('POST', `/api/enrollments/${row.id}/reject`, management, { reason: 'Uma vez' });
    const before = await databaseState();

    const again = await call('POST', `/api/enrollments/${row.id}/reject`, management, {
      reason: 'Duas vezes',
    });
    const review = await call('POST', `/api/enrollments/${row.id}/start-review`, management);

    expect(again.statusCode).toBe(409);
    expect(again.json<{ error: { code: string } }>().error.code).toBe('invalid_status');
    expect(review.statusCode).toBe(409);
    expect(await databaseState()).toEqual(before);
  });
});

describe('GET /api/enrollments/:id/files/:fileId', () => {
  it('streams an enrollment file inline to management with the file CSP', async () => {
    const management = await caller(['management']);
    const content = fixtures.pdf(321);
    const row = await submitted(adultForm(), [content]);
    const [link] = await db()
      .select()
      .from(enrollmentFiles)
      .where(eq(enrollmentFiles.enrollmentId, row.id));

    const response = await call(
      'GET',
      `/api/enrollments/${row.id}/files/${link!.fileId}`,
      management,
    );

    expect(response.statusCode).toBe(200);
    expect(response.rawPayload).toEqual(content);
    expect(response.headers['content-type']).toBe('application/pdf');
    expect(response.headers['content-disposition']).toBe(
      `inline; filename="doc-0.pdf"; filename*=UTF-8''doc-0.pdf`,
    );
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers['content-security-policy']).toBe(FILE_CSP);
  });

  it("answers 404 for another enrollment's file, an unknown file and an unknown enrollment", async () => {
    const management = await caller(['management']);
    const mine = await submitted(adultForm(), [fixtures.pdf()]);
    const theirs = await submitted(adultForm(), [fixtures.pdf()]);
    const [theirLink] = await db()
      .select()
      .from(enrollmentFiles)
      .where(eq(enrollmentFiles.enrollmentId, theirs.id));

    for (const url of [
      `/api/enrollments/${mine.id}/files/${theirLink!.fileId}`,
      `/api/enrollments/${mine.id}/files/${MISSING_ID}`,
      `/api/enrollments/${MISSING_ID}/files/${theirLink!.fileId}`,
    ]) {
      const response = await call('GET', url, management);
      expect(response.statusCode).toBe(404);
      expect(response.headers['content-type']).toMatch(/^application\/json/);
    }
  });
});

describe('access to the queue routes', () => {
  async function routes() {
    const row = await submitted(adultForm(), [fixtures.pdf()]);
    const [link] = await db()
      .select()
      .from(enrollmentFiles)
      .where(eq(enrollmentFiles.enrollmentId, row.id));
    return [
      ['GET', '/api/enrollments', undefined],
      ['GET', `/api/enrollments/${row.id}`, undefined],
      ['GET', `/api/enrollments/${row.id}/files/${link!.fileId}`, undefined],
      ['PATCH', `/api/enrollments/${row.id}`, adultForm()],
      ['POST', `/api/enrollments/${row.id}/start-review`, undefined],
      ['POST', `/api/enrollments/${row.id}/reject`, { reason: 'Não' }],
    ] as const;
  }

  it('answers 401 to every queue route without a session and changes nothing', async () => {
    const list = await routes();
    const before = await databaseState();
    for (const [method, url, body] of list) {
      const response = await call(method, url, null, body);
      expect(response.statusCode, `${method} ${url}`).toBe(401);
    }
    expect(await databaseState()).toEqual(before);
  });

  const deniedCallers: [string, () => Promise<Caller>][] = [
    ['coach', () => caller(['coach'])],
    ['athlete', athleteCaller],
    ['guardian', guardianCaller],
    ['no role', () => caller([])],
  ];

  for (const [label, make] of deniedCallers) {
    it(`answers 403 to a ${label} on every queue route and changes nothing`, async () => {
      const who = await make();
      const list = await routes();
      const before = await databaseState();
      for (const [method, url, body] of list) {
        const response = await call(method, url, who, body);
        expect(response.statusCode, `${method} ${url}`).toBe(403);
        expect(response.body).not.toContain('%PDF');
      }
      expect(await databaseState()).toEqual(before);
    });
  }
});

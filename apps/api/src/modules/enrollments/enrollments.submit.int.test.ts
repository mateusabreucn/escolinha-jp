import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adultForm,
  ENROLLMENT_TEST_NOW,
  minorForm,
  nextCpf,
  TRACKED_ALLERGY,
  TRACKED_INCOME,
  TRACKED_NOTES,
} from '../../../test/helpers/enrollment-forms.js';
import { fixtures, multipartForm, type FormPart } from '../../../test/helpers/files.js';
import { leakyPhoto } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  auditLogs,
  documentTypes,
  enrollmentFiles,
  enrollments,
  files,
  modalities,
  people,
} from '../../db/schema/index.js';
import { seedCatalogDefaults } from '../catalogs/catalogs.seed.js';

const MB = 1024 * 1024;

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
const logLines: string[] = [];

const db = () => connection.db;

/** Each test sends from its own address, so the 10/hour limit of one never reaches another. */
let ipCounter = 1;
const nextIp = () => `10.124.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;

let identityTypeId: string;
let residenceTypeId: string;
let competitionTypeId: string;
let guardianTypeId: string;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  await seedCatalogDefaults(connection.db);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-enrollments-'));
  app = await buildApp({
    config: testConfig(database.url, {
      storageDriver: 'local',
      localStorageDir: storageDir,
      logLevel: 'debug',
    }),
    db: connection.db,
    now: () => ENROLLMENT_TEST_NOW,
    logStream: new Writable({
      write(chunk: Buffer, _encoding, done) {
        logLines.push(chunk.toString('utf8'));
        done();
      },
    }),
  });
  const types = await connection.db.select().from(documentTypes);
  const byCode = (code: string) => {
    const row = types.find((type) => type.code === code);
    if (!row) throw new Error(`seed has no document type ${code}`);
    return row.id;
  };
  identityTypeId = byCode('athlete_identity');
  residenceTypeId = byCode('proof_of_residence');
  competitionTypeId = byCode('medical_certificate');
  guardianTypeId = byCode('guardian_identity');
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

interface Document {
  typeId?: string;
  filename?: string;
  content: Buffer;
}

interface SubmitOptions {
  /** A value, or `null` to leave the part out. The default is a valid adult form. */
  snapshot?: unknown;
  honeypot?: string;
  documents?: Document[];
  /** Overrides the document type parts (default: one per document, in order). */
  documentTypeIds?: string[];
  extraParts?: FormPart[];
  ip?: string;
  origin?: string | null;
}

/** The public form's request, built as the panel sends it: fields first, then the files. */
function submit(options: SubmitOptions = {}) {
  const parts: FormPart[] = [];
  const snapshot = options.snapshot === undefined ? adultForm() : options.snapshot;
  if (snapshot !== null) {
    parts.push({
      name: 'snapshot',
      value: typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot),
    });
  }
  if (options.honeypot !== undefined) parts.push({ name: 'website', value: options.honeypot });
  const documents = options.documents ?? [];
  const typeIds =
    options.documentTypeIds ?? documents.map((document) => document.typeId ?? identityTypeId);
  for (const typeId of typeIds) parts.push({ name: 'documentTypeIds', value: typeId });
  documents.forEach((document, index) =>
    parts.push({
      name: 'documents',
      filename: document.filename ?? `documento-${index + 1}.pdf`,
      content: document.content,
      contentType: 'application/pdf',
    }),
  );
  parts.push(...(options.extraParts ?? []));
  const { payload, headers } = multipartForm(parts);
  const origin = options.origin === undefined ? TEST_APP_URL : options.origin;
  return app.inject({
    method: 'POST',
    url: '/api/public/enrollments',
    remoteAddress: options.ip ?? nextIp(),
    headers: { ...headers, ...(origin === null ? {} : { origin }) },
    payload,
  });
}

async function storedObjectCount(): Promise<number> {
  const entries = await readdir(storageDir, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).length;
}

async function counts() {
  return {
    enrollments: (await db().select({ id: enrollments.id }).from(enrollments)).length,
    files: (await db().select({ id: files.id }).from(files)).length,
    links: (await db().select({ id: enrollmentFiles.id }).from(enrollmentFiles)).length,
    audit: (await db().select({ id: auditLogs.id }).from(auditLogs)).length,
    objects: await storedObjectCount(),
  };
}

/** Runs `action` and checks it left no enrollment, file row, link, audit row or stored object. */
async function expectNothingStored(action: () => Promise<unknown>): Promise<void> {
  const before = await counts();
  await action();
  expect(await counts()).toEqual(before);
}

async function enrollmentByProtocol(protocol: string) {
  const [row] = await db().select().from(enrollments).where(eq(enrollments.protocol, protocol));
  if (!row) throw new Error(`no enrollment ${protocol}`);
  return row;
}

const protocolNumber = (protocol: string) => Number(protocol.split('-')[2]);

const VALIDATION = {
  error: {
    code: 'validation_failed',
    message: 'Dados inválidos. Revise os campos e tente novamente.',
  },
};

describe('GET /api/public/enrollment-options', () => {
  it('answers without a session with the active modality tree and the enrollment document types only', async () => {
    const [corrida] = await db().select().from(modalities).where(eq(modalities.name, 'Corrida'));
    await db().insert(modalities).values({ name: 'Marcha', parentId: corrida!.id, active: false });
    await db().insert(modalities).values({ name: 'Paralímpico', active: false });

    const response = await app.inject({ method: 'GET', url: '/api/public/enrollment-options' });

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      modalities: { id: string; name: string; children: { id: string; name: string }[] }[];
      documentTypes: { id: string; name: string; minorsOnly: boolean }[];
    }>();
    expect(Object.keys(body).sort()).toEqual(['documentTypes', 'modalities']);
    expect(body.modalities.map((modality) => modality.name)).toEqual([
      'Campo',
      'Corrida',
      'Provas combinadas',
    ]);
    const running = body.modalities.find((modality) => modality.name === 'Corrida')!;
    expect(running.children.map((child) => child.name)).toEqual([
      'Barreiras',
      'Corrida de rua',
      'Fundo',
      'Marcha atlética',
      'Meio-fundo',
      'Obstáculos',
      'Revezamentos',
      'Velocidade',
    ]);
    expect(Object.keys(running).sort()).toEqual(['children', 'id', 'name']);
    expect(Object.keys(running.children[0]!).sort()).toEqual(['id', 'name']);
    expect(body.documentTypes).toEqual([
      { id: residenceTypeId, name: 'Comprovante de residência', minorsOnly: false },
      { id: identityTypeId, name: 'Documento de identidade do atleta', minorsOnly: false },
      { id: guardianTypeId, name: 'Documento do responsável', minorsOnly: true },
    ]);
  });
});

describe('POST /api/public/enrollments', () => {
  it('stores a valid adult submission as pending and answers 201 with the protocol only', async () => {
    const ip = nextIp();
    const form = adultForm();

    const response = await submit({ snapshot: form, ip });

    expect(response.statusCode).toBe(201);
    const body = response.json<{ protocol: string }>();
    expect(Object.keys(body)).toEqual(['protocol']);
    expect(body.protocol).toMatch(/^INS-2026-\d{4}$/);
    const row = await enrollmentByProtocol(body.protocol);
    expect(row.status).toBe('pending');
    expect(row.submittedIp).toBe(ip);
    expect(row.submittedAt.toISOString()).toBe(ENROLLMENT_TEST_NOW.toISOString());
    expect(row.reviewedBy).toBeNull();
    // Stored as the schema's output: digits only, trimmed.
    const stored = row.formData as ReturnType<typeof adultForm>;
    expect(stored.athlete.cpf).toBe(form.athlete.cpf.replace(/\D/g, ''));
    expect(stored.address.state).toBe('GO');
    expect(stored.health.allergies).toBe(TRACKED_ALLERGY);
  });

  it('accepts a minor with a guardian and numbers protocols in sequence', async () => {
    const first = await submit({ snapshot: adultForm() });
    const second = await submit({ snapshot: minorForm() });

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    const a = first.json<{ protocol: string }>().protocol;
    const b = second.json<{ protocol: string }>().protocol;
    expect(protocolNumber(b)).toBe(protocolNumber(a) + 1);
    const row = await enrollmentByProtocol(b);
    expect((row.formData as { guardians: unknown[] }).guardians).toHaveLength(1);
  });

  it('answers a repeated CPF and a CPF of a known person exactly like a new one (M4-D12)', async () => {
    const cpf = nextCpf();
    const known = nextCpf();
    await db().insert(people).values({ fullName: 'Pessoa Conhecida', cpf: known });

    const fresh = await submit({ snapshot: adultForm({ cpf }) });
    const repeated = await submit({ snapshot: adultForm({ cpf }) });
    const ofKnown = await submit({ snapshot: adultForm({ cpf: known }) });

    for (const response of [fresh, repeated, ofKnown]) {
      expect(response.statusCode).toBe(201);
      expect(Object.keys(response.json<object>())).toEqual(['protocol']);
      expect(response.headers['content-type']).toBe(fresh.headers['content-type']);
    }
  });

  it('writes an enrollment.submit audit row with no actor and no health or socioeconomic value', async () => {
    const response = await submit({ snapshot: adultForm() });
    const { id } = await enrollmentByProtocol(response.json<{ protocol: string }>().protocol);

    const rows = await db().select().from(auditLogs).where(eq(auditLogs.entityId, id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'enrollment.submit', actorUserId: null });
    const text = JSON.stringify(rows[0]);
    for (const tracked of [TRACKED_ALLERGY, TRACKED_NOTES, TRACKED_INCOME]) {
      expect(text).not.toContain(tracked);
    }
  });

  it('refuses an invalid snapshot with 400 and stores nothing', async () => {
    const form = adultForm();
    form.athlete.cpf = '111.111.111-11';
    await expectNothingStored(async () => {
      const response = await submit({ snapshot: form });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual(VALIDATION);
    });
  });

  it('refuses a state that is not a Brazilian UF with 400 and stores nothing', async () => {
    const form = adultForm();
    form.address.state = 'XX';
    await expectNothingStored(async () => {
      const response = await submit({ snapshot: form });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual(VALIDATION);
    });
  });

  it('refuses a minor without a guardian, a missing snapshot and a snapshot that is not JSON', async () => {
    const orphan = minorForm();
    orphan.guardians = [];
    await expectNothingStored(async () => {
      for (const snapshot of [orphan, null, '{not json']) {
        const response = await submit({ snapshot });
        expect(response.statusCode).toBe(400);
        expect(response.json()).toEqual(VALIDATION);
      }
    });
  });

  it('refuses a filled honeypot with the same 400 as any invalid form and stores nothing', async () => {
    await expectNothingStored(async () => {
      const response = await submit({ honeypot: 'https://spam.example' });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual(VALIDATION);
    });
  });

  it('accepts an empty honeypot', async () => {
    const response = await submit({ honeypot: '' });
    expect(response.statusCode).toBe(201);
  });

  it('refuses a snapshot over 64 KB and stores nothing', async () => {
    const form = adultForm();
    const padded = { ...form, padding: 'x'.repeat(64 * 1024) };
    await expectNothingStored(async () => {
      const response = await submit({ snapshot: padded });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual(VALIDATION);
    });
  });

  it('refuses an unknown part and a request that is not multipart', async () => {
    await expectNothingStored(async () => {
      const extra = await submit({ extraParts: [{ name: 'status', value: 'approved' }] });
      expect(extra.statusCode).toBe(400);

      const json = await app.inject({
        method: 'POST',
        url: '/api/public/enrollments',
        remoteAddress: nextIp(),
        headers: { origin: TEST_APP_URL },
        payload: { snapshot: adultForm() },
      });
      expect(json.statusCode).toBe(400);
      expect(json.json<{ error: { code: string } }>().error.code).toBeTypeOf('string');
    });
  });

  it('refuses a request from another origin with 403 and stores nothing', async () => {
    await expectNothingStored(async () => {
      const foreign = await submit({ origin: 'https://evil.example' });
      const missing = await submit({ origin: null });
      expect(foreign.statusCode).toBe(403);
      expect(missing.statusCode).toBe(403);
    });
  });

  it('answers 429 with the shared body after 30 submissions from one IP in an hour', async () => {
    const ip = nextIp();
    for (let attempt = 0; attempt < 30; attempt++) {
      // Refused submissions count as well: the limit bounds the work, not the successes.
      const response = await submit({ ip, snapshot: attempt % 2 === 0 ? adultForm() : null });
      expect(response.statusCode).not.toBe(429);
    }

    await expectNothingStored(async () => {
      const limited = await submit({ ip });
      expect(limited.statusCode).toBe(429);
      expect(limited.json()).toEqual({
        error: {
          code: 'rate_limited',
          message: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
        },
      });
    });
    expect((await submit({ ip: nextIp() })).statusCode).toBe(201);
  });

  it('keeps health and socioeconomic values out of the log and out of error bodies', async () => {
    logLines.length = 0;
    const ok = await submit({ snapshot: adultForm() });
    const bad = adultForm();
    bad.athlete.birthDate = '2099-01-01';
    const refused = await submit({ snapshot: bad });

    expect(ok.statusCode).toBe(201);
    expect(refused.statusCode).toBe(400);
    const everything = logLines.join('') + refused.body;
    expect(logLines.length).toBeGreaterThan(0);
    for (const tracked of [TRACKED_ALLERGY, TRACKED_NOTES, TRACKED_INCOME]) {
      expect(everything).not.toContain(tracked);
    }
  });

  describe('documents (M4-D3)', () => {
    it('stores a submission with no documents and links no file', async () => {
      const before = await counts();
      const response = await submit({ documents: [] });

      expect(response.statusCode).toBe(201);
      const after = await counts();
      expect(after.files).toBe(before.files);
      expect(after.links).toBe(before.links);
      expect(after.objects).toBe(before.objects);
    });

    it.each(['jpeg', 'png', 'webp'] as const)(
      'keeps a photographed document (%s) byte for byte, metadata included: it is evidence',
      async (format) => {
        const photo = await leakyPhoto(format);

        const response = await submit({ documents: [{ content: photo.bytes }] });

        expect(response.statusCode).toBe(201);
        const { protocol } = response.json<{ protocol: string }>();
        const [stored] = await db()
          .select({ file: files })
          .from(enrollmentFiles)
          .innerJoin(files, eq(files.id, enrollmentFiles.fileId))
          .where(eq(enrollmentFiles.enrollmentId, (await enrollmentByProtocol(protocol)).id));
        const bytes = await readFile(join(storageDir, stored!.file.storageKey));
        expect(bytes.equals(photo.bytes)).toBe(true);
        expect(stored!.file).toMatchObject({
          sizeBytes: photo.bytes.length,
          sha256: createHash('sha256').update(photo.bytes).digest('hex'),
        });
      },
    );

    it('stores two documents anonymously and links each to the enrollment with its type', async () => {
      const pdf = fixtures.pdf(100);
      const png = fixtures.png();
      const before = await counts();

      const response = await submit({
        documents: [
          { typeId: identityTypeId, filename: 'RG.pdf', content: pdf },
          { typeId: residenceTypeId, filename: 'conta de luz.png', content: png },
        ],
      });

      expect(response.statusCode).toBe(201);
      expect(Object.keys(response.json<object>())).toEqual(['protocol']);
      const enrollment = await enrollmentByProtocol(response.json<{ protocol: string }>().protocol);
      const linked = await db()
        .select({ link: enrollmentFiles, file: files })
        .from(enrollmentFiles)
        .innerJoin(files, eq(files.id, enrollmentFiles.fileId))
        .where(eq(enrollmentFiles.enrollmentId, enrollment.id))
        .orderBy(asc(files.originalName));
      expect(linked.map(({ link, file }) => [file.originalName, link.documentTypeId])).toEqual([
        ['RG.pdf', identityTypeId],
        ['conta de luz.png', residenceTypeId],
      ]);
      for (const { file } of linked) {
        expect(file).toMatchObject({ kind: 'enrollment_document', uploadedBy: null });
      }
      expect(linked.map(({ file }) => file.mimeType)).toEqual(['application/pdf', 'image/png']);
      expect(await readFile(join(storageDir, linked[0]!.file.storageKey))).toEqual(pdf);
      const after = await counts();
      expect(after.objects).toBe(before.objects + 2);
      expect(after.links).toBe(before.links + 2);
    });

    it('accepts six documents', async () => {
      const documents = Array.from({ length: 6 }, () => ({ content: fixtures.pdf() }));
      const response = await submit({ documents });
      expect(response.statusCode).toBe(201);
    });

    it('refuses seven files with 400 and stores nothing', async () => {
      const documents = Array.from({ length: 7 }, () => ({ content: fixtures.pdf() }));
      await expectNothingStored(async () => {
        const response = await submit({ documents, documentTypeIds: [] });
        expect(response.statusCode).toBe(400);
        expect(response.json()).toEqual({
          error: { code: 'too_many_files', message: 'Envie no máximo 6 arquivos.' },
        });
      });
    });

    it('refuses a disallowed type after a valid file with 400 and stores nothing', async () => {
      await expectNothingStored(async () => {
        const response = await submit({
          documents: [
            { content: fixtures.pdf() },
            { filename: 'foto.png', content: fixtures.html() },
          ],
        });
        expect(response.statusCode).toBe(400);
        expect(response.json()).toEqual({
          error: {
            code: 'file_type_not_allowed',
            message: 'Tipo de arquivo não permitido. Envie um arquivo PDF, JPEG, PNG ou WEBP.',
          },
        });
      });
    });

    it('refuses a file over 10 MB with 400 and stores nothing', async () => {
      await expectNothingStored(async () => {
        const response = await submit({
          documents: [{ content: fixtures.pdf(10 * MB + 1 - fixtures.pdf().length) }],
        });
        expect(response.statusCode).toBe(400);
        expect(response.json()).toEqual({
          error: { code: 'file_too_large', message: 'O arquivo passa do limite de 10 MB.' },
        });
      });
    });

    it('refuses more than 30 MB in total with 400 and stores nothing', async () => {
      const eightMb = fixtures.pdf(8 * MB);
      await expectNothingStored(async () => {
        const response = await submit({
          documents: [eightMb, eightMb, eightMb, eightMb].map((content) => ({ content })),
        });
        expect(response.statusCode).toBe(400);
        expect(response.json()).toEqual({
          error: {
            code: 'files_too_large',
            message: 'Os arquivos passam do limite de 30 MB no total.',
          },
        });
      });
    });

    it('refuses a document type outside the active enrollment types and stores nothing', async () => {
      await expectNothingStored(async () => {
        for (const typeId of [competitionTypeId, '00000000-0000-4000-8000-000000000000', 'abc']) {
          const response = await submit({ documents: [{ typeId, content: fixtures.pdf() }] });
          expect(response.statusCode).toBe(400);
          expect(response.json<{ error: { code: string } }>().error.code).toBe(
            'invalid_document_type',
          );
        }
      });
    });

    it('refuses a document type count that does not match the files and stores nothing', async () => {
      await expectNothingStored(async () => {
        const missing = await submit({
          documents: [{ content: fixtures.pdf() }],
          documentTypeIds: [],
        });
        const extra = await submit({
          documents: [{ content: fixtures.pdf() }],
          documentTypeIds: [identityTypeId, residenceTypeId],
        });
        expect(missing.statusCode).toBe(400);
        expect(extra.statusCode).toBe(400);
      });
    });

    it('pairs the n-th type with the n-th file whatever the order of the parts', async () => {
      const { payload, headers } = multipartForm([
        { name: 'documents', filename: 'conta.pdf', content: fixtures.pdf(1) },
        { name: 'documentTypeIds', value: residenceTypeId },
        { name: 'documents', filename: 'rg.png', content: fixtures.png() },
        { name: 'snapshot', value: JSON.stringify(adultForm()) },
        { name: 'documentTypeIds', value: identityTypeId },
      ]);
      const response = await app.inject({
        method: 'POST',
        url: '/api/public/enrollments',
        remoteAddress: nextIp(),
        headers: { ...headers, origin: TEST_APP_URL },
        payload,
      });

      expect(response.statusCode).toBe(201);
      const enrollment = await enrollmentByProtocol(response.json<{ protocol: string }>().protocol);
      const linked = await db()
        .select({ name: files.originalName, type: enrollmentFiles.documentTypeId })
        .from(enrollmentFiles)
        .innerJoin(files, eq(files.id, enrollmentFiles.fileId))
        .where(eq(enrollmentFiles.enrollmentId, enrollment.id))
        .orderBy(asc(files.originalName));
      expect(linked).toEqual([
        { name: 'conta.pdf', type: residenceTypeId },
        { name: 'rg.png', type: identityTypeId },
      ]);
    });

    it('refuses a second snapshot part and stores nothing', async () => {
      await expectNothingStored(async () => {
        const response = await submit({
          extraParts: [{ name: 'snapshot', value: JSON.stringify(adultForm()) }],
        });
        expect(response.statusCode).toBe(400);
      });
    });

    it('refuses an invalid snapshot sent with valid files and stores no file', async () => {
      const form = adultForm();
      form.agreementAccepted = false;
      await expectNothingStored(async () => {
        const response = await submit({ snapshot: form, documents: [{ content: fixtures.pdf() }] });
        expect(response.statusCode).toBe(400);
      });
    });

    it('refuses an enrollment without agreementAccepted and stores nothing', async () => {
      const missing: Record<string, unknown> = adultForm();
      delete missing.agreementAccepted;
      await expectNothingStored(async () => {
        const response = await submit({ snapshot: missing });
        expect(response.statusCode).toBe(400);
      });
    });

    it('stores the submission timestamp and agreementAccepted when accepted', async () => {
      const response = await submit({ snapshot: adultForm() });
      expect(response.statusCode).toBe(201);
      const { protocol } = response.json<{ protocol: string }>();
      const [row] = await db().select().from(enrollments).where(eq(enrollments.protocol, protocol));
      expect(row?.submittedAt).toEqual(ENROLLMENT_TEST_NOW);
      expect(row?.formData).toMatchObject({ agreementAccepted: true });
      expect(row?.formData).not.toHaveProperty('imageConsent');
      expect(row?.formData).not.toHaveProperty('dataConsent');
    });
  });
});

/** The global cap on submissions read at the same time (see MAX_CONCURRENT_SUBMISSIONS). */
const CAPACITY = 3;

const RATE_LIMITED = {
  error: {
    code: 'rate_limited',
    message: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
  },
};

/** A complete submission body with one document. */
function submissionBody(document: Buffer) {
  return multipartForm([
    { name: 'snapshot', value: JSON.stringify(adultForm()) },
    { name: 'documentTypeIds', value: identityTypeId },
    { name: 'documents', filename: 'documento.pdf', content: document },
  ]);
}

/**
 * A submission whose body stops in the middle of its file until the test releases it, as a slow
 * phone upload would. `reading` resolves when the API starts reading the body, which it only does
 * after taking a slot; it rejects if the API answers before reading anything.
 */
function stalledSubmission(document: Buffer) {
  const { payload, headers } = submissionBody(document);
  const splitAt = payload.length - 500;
  let markStarted: () => void = () => undefined;
  const started = new Promise<void>((resolve) => (markStarted = resolve));
  let first = true;
  const stream = new Readable({
    read() {
      if (!first) return;
      first = false;
      this.push(payload.subarray(0, splitAt));
      markStarted();
    },
  });
  const response = app.inject({
    method: 'POST',
    url: '/api/public/enrollments',
    remoteAddress: nextIp(),
    headers: { ...headers, origin: TEST_APP_URL },
    payload: stream,
  });
  const answeredEarly = response.then((early) => {
    throw new Error(`answered ${early.statusCode} before reading the body`);
  });
  return {
    reading: Promise.race([started, answeredEarly]),
    response,
    finish() {
      stream.push(payload.subarray(splitAt));
      stream.push(null);
      return response;
    },
    abort() {
      stream.destroy(new Error('the phone lost its connection'));
      return response.then(
        () => undefined,
        () => undefined,
      );
    },
  };
}

/** Fills every slot with stalled submissions and waits until the API is reading each of them. */
async function fillEverySlot() {
  const stalled = Array.from({ length: CAPACITY }, () => stalledSubmission(fixtures.pdf(2000)));
  await Promise.all(stalled.map((submission) => submission.reading));
  return stalled;
}

describe('POST /api/public/enrollments under concurrent uploads', () => {
  it(`reads at most ${CAPACITY} submissions at once and answers 429 to the next, whatever the IP`, async () => {
    const stalled = await fillEverySlot();

    await expectNothingStored(async () => {
      const extra = await submit({ documents: [{ content: fixtures.pdf() }] });
      expect(extra.statusCode).toBe(429);
      expect(extra.json()).toEqual(RATE_LIMITED);
    });

    const finished = await Promise.all(stalled.map((submission) => submission.finish()));
    expect(finished.map((response) => response.statusCode)).toEqual([201, 201, 201]);
  });

  it('frees the slot when a stalled submission succeeds, is refused or is aborted', async () => {
    const valid = stalledSubmission(fixtures.pdf(2000));
    const refused = stalledSubmission(Buffer.concat([fixtures.html(), Buffer.alloc(2000, 0x20)]));
    const aborted = stalledSubmission(fixtures.pdf(2000));
    await Promise.all([valid.reading, refused.reading, aborted.reading]);
    expect((await submit()).statusCode).toBe(429);

    // A success frees its slot.
    expect((await valid.finish()).statusCode).toBe(201);
    expect((await submit()).statusCode).toBe(201);
    const refill1 = stalledSubmission(fixtures.pdf(2000));
    await refill1.reading;
    expect((await submit()).statusCode).toBe(429);

    // A refusal (here a file of a type not allowed) frees its slot.
    const refusal = await refused.finish();
    expect(refusal.statusCode).toBe(400);
    expect(refusal.json<{ error: { code: string } }>().error.code).toBe('file_type_not_allowed');
    expect((await submit()).statusCode).toBe(201);
    const refill2 = stalledSubmission(fixtures.pdf(2000));
    await refill2.reading;
    expect((await submit()).statusCode).toBe(429);

    // A client that goes away mid-upload frees its slot.
    await aborted.abort();
    expect((await submit()).statusCode).toBe(201);

    await Promise.all([refill1.finish(), refill2.finish()]);
  });

  it('keeps its full capacity after many refused and aborted submissions', async () => {
    const orphan = minorForm();
    orphan.guardians = [];
    const refusals = [
      await submit({ snapshot: orphan }),
      await submit({ snapshot: null }),
      await submit({ honeypot: 'bot' }),
      await submit({ documents: [{ content: fixtures.html() }] }),
      await submit({ documents: Array.from({ length: 7 }, () => ({ content: fixtures.pdf() })) }),
      await submit({ documents: [{ content: fixtures.pdf(10 * MB) }] }),
      await submit({ documents: [{ content: fixtures.pdf() }], documentTypeIds: [] }),
    ];
    expect(refusals.map((response) => response.statusCode)).toEqual([
      400, 400, 400, 400, 400, 400, 400,
    ]);
    for (let attempt = 0; attempt < 4; attempt++) {
      const aborted = stalledSubmission(fixtures.pdf(2000));
      await aborted.reading;
      await aborted.abort();
    }

    const stalled = await fillEverySlot();
    expect((await submit()).statusCode).toBe(429);
    await Promise.all(stalled.map((submission) => submission.finish()));
    expect((await submit()).statusCode).toBe(201);
  });
});

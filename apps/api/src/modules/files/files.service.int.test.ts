import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixtures, multipartFile } from '../../../test/helpers/files.js';
import { jpegWithGps } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { files } from '../../db/schema/index.js';
import type { FileKind, OriginalKind } from './files.rules.js';

const MB = 1024 * 1024;

/** The one CSP a stored file is served with (Mateus, 2026-11-28), replacing the API's default. */
const FILE_CSP =
  "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'";

/** Exactly one Content-Security-Policy header (two would both be enforced), with this value. */
function expectOnlyTheFileCsp(header: string | string[] | number | undefined): void {
  expect(Array.isArray(header)).toBe(false);
  expect(header).toBe(FILE_CSP);
}

/**
 * Files has no route of its own (M4-D4): these test-only routes stand in for the modules that will
 * call `storeUpload` and `sendFile` after their own permission check.
 */
function addTestRoutes(app: FastifyInstance, connection: DbConnection): void {
  app.post<{ Querystring: { kind: FileKind; uploadedBy?: string } }>(
    '/test/upload',
    async (request) => {
      const part = await request.file();
      if (!part) throw new Error('the test sent no file');
      const { kind, uploadedBy = null } = request.query;
      if (kind === 'athlete_photo') {
        const upload = await app.files.prepareUpload(
          { filename: part.filename, bytes: await part.toBuffer() },
          kind,
        );
        return connection.db.transaction((tx) =>
          app.files.storePrepared(tx, upload, uploadedBy as string),
        );
      }
      return connection.db.transaction((tx) =>
        app.files.storeUpload(tx, part, { kind: kind as OriginalKind, uploadedBy }),
      );
    },
  );
  app.get<{ Params: { id: string } }>('/test/files/:id', (request, reply) =>
    app.files.sendFile(reply, request.params.id),
  );
}

describe('files service with the local driver', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  let app: FastifyInstance;
  let storageDir: string;
  let uploaderId: string;

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
    storageDir = await mkdtemp(join(tmpdir(), 'escolinha-files-'));
    app = await buildApp({
      config: testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir }),
      db: connection.db,
    });
    addTestRoutes(app, connection);
    uploaderId = (await createTestUser(connection.db, { email: 'gestao@example.org' })).id;
  });
  afterAll(async () => {
    await app.close();
    await connection.close();
    await database.stop();
    await rm(storageDir, { recursive: true, force: true });
  });

  async function upload(
    filename: string,
    content: Buffer,
    options: { kind?: FileKind; uploadedBy?: string | null; contentType?: string } = {},
  ) {
    const { payload, headers } = multipartFile(filename, content, options.contentType);
    const query = new URLSearchParams({ kind: options.kind ?? 'athlete_document' });
    const uploadedBy = options.uploadedBy === undefined ? uploaderId : options.uploadedBy;
    if (uploadedBy !== null) query.set('uploadedBy', uploadedBy);
    return app.inject({
      method: 'POST',
      url: `/test/upload?${query.toString()}`,
      headers: { ...headers, origin: TEST_APP_URL },
      payload,
    });
  }

  async function storedObjectCount(): Promise<number> {
    const entries = await readdir(storageDir, { recursive: true, withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).length;
  }

  async function rowCount(): Promise<number> {
    return (await connection.db.select({ id: files.id }).from(files)).length;
  }

  async function expectNothingStored(action: () => Promise<unknown>): Promise<void> {
    const [objectsBefore, rowsBefore] = [await storedObjectCount(), await rowCount()];
    await action();
    expect(await storedObjectCount()).toBe(objectsBefore);
    expect(await rowCount()).toBe(rowsBefore);
  }

  async function rowFor(id: string) {
    const [row] = await connection.db.select().from(files).where(eq(files.id, id));
    if (!row) throw new Error(`no files row ${id}`);
    return row;
  }

  describe('storeUpload', () => {
    it('accepts a PDF and stores it under a server-generated key with the detected type', async () => {
      const content = fixtures.pdf();
      const response = await upload('Certidão de nascimento.pdf', content, {
        contentType: 'application/pdf',
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<{ id: string }>();
      const row = await rowFor(body.id);
      expect(row).toMatchObject({
        kind: 'athlete_document',
        mimeType: 'application/pdf',
        sizeBytes: content.length,
        originalName: 'Certidão de nascimento.pdf',
        uploadedBy: uploaderId,
        bucket: 'local',
        isPublic: false,
      });
      expect(row.storageKey).toMatch(
        /^files\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(await readFile(join(storageDir, row.storageKey))).toEqual(content);
    });

    it('stores a PNG renamed .pdf as a PNG, ignoring the declared type', async () => {
      const response = await upload('foto.pdf', fixtures.png(), { contentType: 'application/pdf' });

      expect(response.statusCode).toBe(200);
      const row = await rowFor(response.json<{ id: string }>().id);
      expect(row.mimeType).toBe('image/png');
    });

    it('refuses an HTML file renamed .png and stores nothing', async () => {
      await expectNothingStored(async () => {
        const response = await upload('foto.png', fixtures.html(), { contentType: 'image/png' });
        expect(response.statusCode).toBe(400);
        expect(response.json()).toEqual({
          error: {
            code: 'file_type_not_allowed',
            message: 'Tipo de arquivo não permitido. Envie um arquivo PDF, JPEG, PNG ou WEBP.',
          },
        });
      });
    });

    it('refuses a document of 10 MB + 1 byte mid-stream, leaving no object and no row', async () => {
      await expectNothingStored(async () => {
        const response = await upload(
          'grande.pdf',
          fixtures.pdf(10 * MB + 1 - fixtures.pdf().length),
        );
        expect(response.statusCode).toBe(400);
        expect(response.json()).toEqual({
          error: {
            code: 'file_too_large',
            message: 'O arquivo passa do limite de 10 MB.',
          },
        });
      });
    });

    it('accepts a document of exactly 10 MB', async () => {
      const content = fixtures.pdf(10 * MB - fixtures.pdf().length);
      const response = await upload('limite.pdf', content);

      expect(response.statusCode).toBe(200);
      expect((await rowFor(response.json<{ id: string }>().id)).sizeBytes).toBe(10 * MB);
    });

    it('stores the SHA-256 of the bytes it received', async () => {
      const content = fixtures.pdf(1000);
      const response = await upload('hash.pdf', content);

      const row = await rowFor(response.json<{ id: string }>().id);
      const expected = createHash('sha256').update(content).digest('hex');
      expect(row.sha256).toBe(expected);
      const stored = await readFile(join(storageDir, row.storageKey));
      expect(createHash('sha256').update(stored).digest('hex')).toBe(expected);
    });

    it('keeps only the base name of a client file name with a path', async () => {
      const response = await upload('../../etc/passwd.pdf', fixtures.pdf());

      const row = await rowFor(response.json<{ id: string }>().id);
      expect(row.originalName).toBe('passwd.pdf');
      expect(row.storageKey).toMatch(/^files\/[0-9a-f-]{36}$/);
    });

    describe('photos', () => {
      it('accepts a JPEG', async () => {
        const response = await upload('foto.jpg', fixtures.jpeg(), { kind: 'athlete_photo' });

        expect(response.statusCode).toBe(200);
        const row = await rowFor(response.json<{ id: string }>().id);
        expect(row).toMatchObject({ kind: 'athlete_photo', mimeType: 'image/jpeg' });
      });

      it('refuses a PDF, which is not in the photo allowlist', async () => {
        await expectNothingStored(async () => {
          const response = await upload('foto.pdf', fixtures.pdf(), { kind: 'athlete_photo' });
          expect(response.statusCode).toBe(400);
          expect(response.json()).toEqual({
            error: {
              code: 'file_type_not_allowed',
              message: 'Tipo de arquivo não permitido. Envie um arquivo JPEG, PNG ou WEBP.',
            },
          });
        });
      });

      it('refuses a photo of 5 MB + 1 byte', async () => {
        await expectNothingStored(async () => {
          const content = Buffer.concat([fixtures.jpeg(), Buffer.alloc(5 * MB + 1)]);
          const response = await upload('foto.jpg', content, { kind: 'athlete_photo' });
          expect(response.statusCode).toBe(400);
          expect(response.json<{ error: { code: string; message: string } }>().error).toEqual({
            code: 'file_too_large',
            message: 'O arquivo passa do limite de 5 MB.',
          });
        });
      });
    });

    describe('uploader (M4-D3)', () => {
      it('stores an enrollment document with no uploader', async () => {
        const response = await upload('rg.pdf', fixtures.pdf(), {
          kind: 'enrollment_document',
          uploadedBy: null,
        });

        expect(response.statusCode).toBe(200);
        const row = await rowFor(response.json<{ id: string }>().id);
        expect(row).toMatchObject({ kind: 'enrollment_document', uploadedBy: null });
      });

      it('refuses an athlete_document with no uploader before reading it, storing nothing', async () => {
        await expectNothingStored(async () => {
          const response = await upload('arquivo', fixtures.pdf(), {
            kind: 'athlete_document',
            uploadedBy: null,
          });
          expect(response.statusCode).toBe(500);
          expect(response.json<{ error: { code: string } }>().error.code).toBe('internal_error');
        });
      });

      it('refuses a photo with no uploader, storing nothing', async () => {
        await expectNothingStored(async () => {
          const response = await upload('arquivo', fixtures.png(), {
            kind: 'athlete_photo',
            uploadedBy: null,
          });
          expect(response.statusCode).toBe(500);
        });
      });
    });
  });

  // DEV-359: a photo is processed before the transaction, so storing has two doors. Neither may let
  // an image through with the place where it was taken.
  describe('a kind whose images are cleaned', () => {
    it.each(['post_image', 'athlete_photo', 'attendance_justification'] as const)(
      'storeUpload refuses %s, even when the types are bypassed, and stores nothing',
      async (kind) => {
        const bytes = await jpegWithGps();
        await expectNothingStored(async () => {
          await expect(
            connection.db.transaction((tx) =>
              app.files.storeUpload(
                tx,
                { file: Readable.from(bytes), filename: 'foto.jpg' },
                // @ts-expect-error: the types refuse it first.
                { kind, uploadedBy: uploaderId },
              ),
            ),
          ).rejects.toThrow(/prepareUpload/);
        });
      },
    );

    it('storePrepared refuses anything prepareUpload did not make, and stores nothing', async () => {
      const bytes = await jpegWithGps();
      const real = await app.files.prepareUpload({ filename: 'foto.jpg', bytes }, 'post_image');
      await expectNothingStored(async () => {
        for (const forged of [
          {
            fileId: randomUUID(),
            kind: 'post_image',
            filename: 'a',
            bytes,
            mimeType: 'image/jpeg',
          },
          { ...real, bytes },
        ]) {
          await expect(
            connection.db.transaction((tx) =>
              // @ts-expect-error: the types refuse it first.
              app.files.storePrepared(tx, forged, uploaderId),
            ),
          ).rejects.toThrow(/prepareUpload/);
        }
      });
    });

    it('prepareUpload refuses a kind that keeps the received bytes', async () => {
      await expect(
        // @ts-expect-error: the types refuse it first.
        app.files.prepareUpload({ filename: 'rg.pdf', bytes: fixtures.pdf() }, 'athlete_document'),
      ).rejects.toThrow(/storeUpload/);
    });
  });

  describe('sendFile', () => {
    async function uploaded(filename: string, content: Buffer): Promise<string> {
      const response = await upload(filename, content);
      expect(response.statusCode).toBe(200);
      return response.json<{ id: string }>().id;
    }

    it('streams a PDF inline with exact headers, so it opens in the browser', async () => {
      const content = fixtures.pdf(200);
      const id = await uploaded('Certidão de nascimento.pdf', content);

      const response = await app.inject({ method: 'GET', url: `/test/files/${id}` });

      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toBe('application/pdf');
      expect(response.headers['content-disposition']).toBe(
        `inline; filename="Certidao de nascimento.pdf"; filename*=UTF-8''Certid%C3%A3o%20de%20nascimento.pdf`,
      );
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['cache-control']).toBe('private, no-store');
      expectOnlyTheFileCsp(response.headers['content-security-policy']);
      expect(response.headers['content-length']).toBe(String(content.length));
      expect(response.rawPayload).toEqual(content);
    });

    it('streams an image inline, named with the detected extension', async () => {
      const content = fixtures.png();
      const id = await uploaded('foto.pdf', content);

      const response = await app.inject({ method: 'GET', url: `/test/files/${id}` });

      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toBe('image/png');
      expect(response.headers['content-disposition']).toBe(
        `inline; filename="foto.png"; filename*=UTF-8''foto.png`,
      );
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['cache-control']).toBe('private, no-store');
      expectOnlyTheFileCsp(response.headers['content-security-policy']);
      expect(response.rawPayload).toEqual(content);
    });

    it.each(['00000000-0000-4000-8000-000000000000', 'not-a-uuid'])(
      'answers 404 for the unknown file id %s',
      async (id) => {
        const response = await app.inject({ method: 'GET', url: `/test/files/${id}` });

        expect(response.statusCode).toBe(404);
        expect(response.json()).toEqual({
          error: { code: 'not_found', message: 'Não encontrado.' },
        });
      },
    );
  });
});

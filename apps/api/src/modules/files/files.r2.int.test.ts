import { PassThrough } from 'node:stream';
import {
  CreateBucketCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { MinioContainer, type StartedMinioContainer } from '@testcontainers/minio';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixtures, multipartFile } from '../../../test/helpers/files.js';
import { EXIF_MARKER, jpegWithGps } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import type { R2Config } from '../../config/env.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { files } from '../../db/schema/index.js';

const BUCKET = 'escolinha-test-files';
const PUBLIC_BUCKET = 'escolinha-test-public';
const ACCESS_KEY_ID = 'escolinha-r2-key-id';
const SECRET_ACCESS_KEY = 'escolinha-r2-secret-value';
// MinIO no longer publishes server images on Docker Hub or Quay; pgsty/minio is a community build of
// the same open-source server, pinned to one release.
const MINIO_IMAGE = 'pgsty/minio:RELEASE.2026-08-04T00-00-00Z';

/** The r2 driver speaks the S3 API, so MinIO stands in for Cloudflare R2. */
describe('files service with the r2 driver (MinIO)', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  let minio: StartedMinioContainer;
  let s3: S3Client;
  let r2: R2Config;

  beforeAll(async () => {
    [database, minio] = await Promise.all([
      startTestDatabase(),
      new MinioContainer(MINIO_IMAGE)
        .withUsername(ACCESS_KEY_ID)
        .withPassword(SECRET_ACCESS_KEY)
        .start(),
    ]);
    connection = createDb(database.url);
    r2 = {
      endpoint: minio.getConnectionUrl(),
      accessKeyId: ACCESS_KEY_ID,
      secretAccessKey: SECRET_ACCESS_KEY,
      bucket: BUCKET,
      publicBucket: PUBLIC_BUCKET,
    };
    s3 = new S3Client({
      region: 'auto',
      endpoint: r2.endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId: ACCESS_KEY_ID, secretAccessKey: SECRET_ACCESS_KEY },
    });
    await s3.send(new CreateBucketCommand({ Bucket: BUCKET }));
    await s3.send(new CreateBucketCommand({ Bucket: PUBLIC_BUCKET }));
  });
  afterAll(async () => {
    s3.destroy();
    await connection.close();
    await Promise.all([database.stop(), minio.stop()]);
  });

  /** Builds an app on the r2 driver whose log is captured, with the test-only upload/download routes. */
  async function appWith(credentials: Partial<R2Config> = {}) {
    const log = new PassThrough();
    const lines: string[] = [];
    log.on('data', (chunk: Buffer) => lines.push(chunk.toString('utf8')));
    const app: FastifyInstance = await buildApp({
      config: testConfig(database.url, {
        logLevel: 'trace',
        storageDriver: 'r2',
        r2: { ...r2, ...credentials },
      }),
      db: connection.db,
      logStream: log,
    });
    app.post('/test/upload', async (request) => {
      const part = await request.file();
      if (!part) throw new Error('the test sent no file');
      return connection.db.transaction((tx) =>
        app.files.storeUpload(tx, part, { kind: 'enrollment_document', uploadedBy: null }),
      );
    });
    app.post('/test/public-image', async (request) => {
      const part = await request.file();
      if (!part) throw new Error('the test sent no file');
      const bytes = await part.toBuffer();
      return connection.db.transaction((tx) =>
        app.files.storePublicImage(tx, { bytes, purpose: 'hero', uploadedBy: null }),
      );
    });
    app.get<{ Params: { id: string } }>('/test/files/:id', (request, reply) =>
      app.files.sendFile(reply, request.params.id),
    );
    return { app, logText: () => lines.join('') };
  }

  function upload(app: FastifyInstance, content: Buffer) {
    const { payload, headers } = multipartFile('documento.pdf', content, 'application/pdf');
    return app.inject({
      method: 'POST',
      url: '/test/upload',
      headers: { ...headers, origin: TEST_APP_URL },
      payload,
    });
  }

  it('puts the object in the bucket under its key and streams it back', async () => {
    const { app } = await appWith();
    const content = fixtures.pdf(500);

    const uploaded = await upload(app, content);
    expect(uploaded.statusCode).toBe(200);
    const [row] = await connection.db
      .select()
      .from(files)
      .where(eq(files.id, uploaded.json<{ id: string }>().id));
    expect(row).toMatchObject({ bucket: BUCKET, mimeType: 'application/pdf' });

    const object = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: row?.storageKey }));
    expect(object.ContentType).toBe('application/pdf');
    expect(Buffer.from(await object.Body!.transformToByteArray())).toEqual(content);

    const downloaded = await app.inject({ method: 'GET', url: `/test/files/${row?.id}` });
    expect(downloaded.statusCode).toBe(200);
    expect(downloaded.headers['content-type']).toBe('application/pdf');
    expect(downloaded.rawPayload).toEqual(content);
    await app.close();
  });

  it('puts nothing in the bucket when the upload is refused', async () => {
    const { app } = await appWith();
    const before = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET }));

    const response = await upload(app, fixtures.html());

    expect(response.statusCode).toBe(400);
    const after = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET }));
    expect(after.KeyCount).toBe(before.KeyCount);
    await app.close();
  });

  it.each([
    ['a wrong secret', { secretAccessKey: 'wrong-r2-secret-value' }],
    ['an unknown access key id', { accessKeyId: 'unknown-r2-key-id-value' }],
  ])(
    'never writes the R2 credentials to the log or a response when R2 refuses %s',
    async (_case, credentials) => {
      const { app, logText } = await appWith(credentials);

      const response = await upload(app, fixtures.pdf());

      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({
        error: {
          code: 'internal_error',
          message: 'Algo deu errado. Tente novamente em instantes.',
        },
      });
      await app.close();
      const text = logText();
      expect(text).toContain('request failed');
      const secrets = [ACCESS_KEY_ID, SECRET_ACCESS_KEY, ...Object.values(credentials)];
      for (const secret of secrets) {
        expect(text).not.toContain(secret);
        expect(response.body).not.toContain(secret);
      }
    },
  );

  it('stores a public image in the public bucket only, without metadata, and streams it back', async () => {
    const { app } = await appWith();
    const original = await jpegWithGps(1800, 1200);
    const privateBefore = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET }));

    const { payload, headers } = multipartFile('casa.jpg', original, 'image/jpeg');
    const stored = await app.inject({
      method: 'POST',
      url: '/test/public-image',
      headers: { ...headers, origin: TEST_APP_URL },
      payload,
    });
    expect(stored.statusCode).toBe(200);
    const [row] = await connection.db
      .select()
      .from(files)
      .where(eq(files.id, stored.json<{ id: string }>().id));
    expect(row).toMatchObject({ bucket: PUBLIC_BUCKET, kind: 'site_image', isPublic: true });

    const object = await s3.send(
      new GetObjectCommand({ Bucket: PUBLIC_BUCKET, Key: row?.storageKey }),
    );
    expect(object.ContentType).toBe('image/jpeg');
    const bytes = Buffer.from(await object.Body!.transformToByteArray());
    expect(bytes.includes(EXIF_MARKER)).toBe(false);
    expect((await sharp(bytes).metadata()).exif).toBeUndefined();
    const privateAfter = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET }));
    expect(privateAfter.KeyCount).toBe(privateBefore.KeyCount);

    const served = await app.inject({ method: 'GET', url: `/api/public/media/${row?.id}` });
    expect(served.statusCode).toBe(200);
    expect(served.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(served.rawPayload).toEqual(bytes);

    // The same key is not served from the private bucket's route.
    const viaPrivate = await app.inject({ method: 'GET', url: `/test/files/${row?.id}` });
    expect(viaPrivate.statusCode).toBe(404);
    await app.close();
  });
});

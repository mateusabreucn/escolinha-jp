import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures } from '../../../test/helpers/feedback-fixtures.js';
import { multipartForm } from '../../../test/helpers/files.js';
import { jpegWithGps, EXIF_MARKER } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { files, postImages, posts } from '../../db/schema/index.js';
import { createPublicStorageDriver } from '../files/files.storage.js';

// GET /public/media/:id (M9-D9): the only way a public image leaves the API. No session, one
// cacheable answer, and never a private file.

const COOKIE = 'jp_session';
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
const db = () => connection.db;
const f = feedbackFixtures(db, () => app, 'public-media');

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-public-media-'));
  app = await buildApp({
    config: testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir }),
    db: connection.db,
  });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

async function uploadPublicImage(): Promise<{ fileId: string; url: string }> {
  const staff = await f.caller(['management']);
  const form = multipartForm([
    { name: 'file', filename: 'foto.jpg', content: await jpegWithGps(), contentType: 'image/jpeg' },
    { name: 'purpose', value: 'hero' },
  ]);
  const res = await app.inject({
    method: 'POST',
    url: '/api/site/images',
    headers: { ...form.headers, origin: TEST_APP_URL },
    cookies: { [COOKIE]: staff.cookie },
    payload: form.payload,
  });
  expect(res.statusCode).toBe(201);
  return res.json<{ fileId: string; url: string }>();
}

describe('GET /public/media/:id', () => {
  it('streams a public image without a session, cacheable for a year and never sniffed', async () => {
    const { fileId, url } = await uploadPublicImage();
    const [row] = await db().select().from(files).where(eq(files.id, fileId));
    const stored = await readFile(join(storageDir, 'public', row!.storageKey));

    const res = await app.inject({ method: 'GET', url });

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(res.headers['content-length']).toBe(String(stored.length));
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.rawPayload.equals(stored)).toBe(true);
    expect(res.rawPayload.includes(EXIF_MARKER)).toBe(false);
  });

  it('does not need or read a session cookie', async () => {
    const { url } = await uploadPublicImage();
    const res = await app.inject({
      method: 'GET',
      url,
      cookies: { [COOKIE]: 'not-a-valid-session' },
    });
    expect(res.statusCode).toBe(200);
  });

  it('answers 404 to an unknown id and to an id that is not a uuid', async () => {
    for (const id of [UNKNOWN, 'not-a-uuid', '1']) {
      const res = await app.inject({ method: 'GET', url: `/api/public/media/${id}` });
      expect(res.statusCode).toBe(404);
      expect(errorOf(res).code).toBe('not_found');
    }
  });

  it('answers 404 to the id of a private post image', async () => {
    const staff = await f.caller(['management']);
    const form = multipartForm([
      { name: 'file', filename: 'p.jpg', content: await jpegWithGps(), contentType: 'image/jpeg' },
    ]);
    const [post] = await db()
      .insert(posts)
      .values({ type: 'notice', title: 'Aviso', body: 'Corpo', authorUserId: staff.userId })
      .returning({ id: posts.id });
    const put = await app.inject({
      method: 'PUT',
      url: `/api/posts/${post!.id}/images`,
      headers: { ...form.headers, origin: TEST_APP_URL },
      cookies: { [COOKIE]: staff.cookie },
      payload: form.payload,
    });
    expect(put.statusCode).toBe(201);
    const { fileId } = put.json<{ fileId: string }>();
    const [image] = await db().select().from(postImages).where(eq(postImages.fileId, fileId));
    expect(image).toBeDefined();

    const res = await app.inject({ method: 'GET', url: `/api/public/media/${fileId}` });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).not.toMatch(/^image\//);
  });

  it.each(['athlete_photo', 'athlete_document', 'enrollment_document'] as const)(
    'answers 404 to a %s file',
    async (kind) => {
      const staff = await f.caller(['management']);
      const [row] = await db()
        .insert(files)
        .values({
          storageKey: `files/${crypto.randomUUID()}`,
          bucket: 'local',
          originalName: 'segredo.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 10,
          kind,
          uploadedBy: staff.userId,
          isPublic: false,
        })
        .returning({ id: files.id });
      const res = await app.inject({ method: 'GET', url: `/api/public/media/${row!.id}` });
      expect(res.statusCode).toBe(404);
    },
  );

  it('answers 404 to a site_image that is not in the public bucket or not public', async () => {
    const staff = await f.caller(['management']);
    const insert = async (values: Partial<typeof files.$inferInsert>) => {
      const [row] = await db()
        .insert(files)
        .values({
          storageKey: `files/${crypto.randomUUID()}`,
          bucket: 'local',
          originalName: 'x.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 10,
          kind: 'site_image',
          uploadedBy: staff.userId,
          isPublic: true,
          ...values,
        })
        .returning({ id: files.id });
      return row!.id;
    };
    const inPrivateBucket = await insert({ bucket: 'local' });
    // DEV-296 review: this row has a real object in the public bucket, so only the `is_public`
    // check can refuse it.
    const notPublicKey = `files/${crypto.randomUUID()}`;
    const bytes = await jpegWithGps();
    await createPublicStorageDriver({
      storageDriver: 'local',
      localStorageDir: storageDir,
      r2: null,
    }).put(notPublicKey, Readable.from(bytes), {
      contentType: 'image/jpeg',
      sizeBytes: bytes.length,
    });
    const notPublic = await insert({
      bucket: 'local-public',
      isPublic: false,
      storageKey: notPublicKey,
      sizeBytes: bytes.length,
    });
    // The same row marked public is served, so the object really is readable.
    await db().update(files).set({ isPublic: true }).where(eq(files.id, notPublic));
    expect(
      (await app.inject({ method: 'GET', url: `/api/public/media/${notPublic}` })).statusCode,
    ).toBe(200);
    await db().update(files).set({ isPublic: false }).where(eq(files.id, notPublic));
    for (const id of [inPrivateBucket, notPublic]) {
      const res = await app.inject({ method: 'GET', url: `/api/public/media/${id}` });
      expect(res.statusCode).toBe(404);
    }
  });

  it('answers 404 when the row exists but the object is gone', async () => {
    const { fileId, url } = await uploadPublicImage();
    const [row] = await db().select().from(files).where(eq(files.id, fileId));
    await rm(join(storageDir, 'public', row!.storageKey));
    const res = await app.inject({ method: 'GET', url });
    expect(res.statusCode).toBe(404);
  });
});

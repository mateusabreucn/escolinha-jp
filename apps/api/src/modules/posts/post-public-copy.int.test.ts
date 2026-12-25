import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { multipartForm } from '../../../test/helpers/files.js';
import { EXIF_MARKER, jpegWithGps } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { files, postImages, posts } from '../../db/schema/index.js';

// The public copy of post images (M9-D10): a post's images have a metadata-free copy in the
// public bucket exactly while the post is public, and never otherwise.

const COOKIE = 'jp_session';
const NOW = new Date('2026-12-14T15:00:00.000Z');

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
let staff: Caller;
const db = () => connection.db;
const f = feedbackFixtures(db, () => app, 'public-copy');

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-public-copy-'));
  app = await buildApp({
    config: testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir }),
    db: connection.db,
    now: () => NOW,
  });
  staff = await f.caller(['management']);
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

async function createPost(isPublic: boolean): Promise<string> {
  const res = await f.call('POST', '/api/posts', staff, {
    type: 'news',
    title: 'Notícia com fotos',
    body: 'Corpo',
    isPublic,
    targets: [{ kind: 'everyone' }],
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string }>().id;
}

async function upload(postId: string): Promise<string> {
  const form = multipartForm([
    { name: 'file', filename: 'p.jpg', content: await jpegWithGps(), contentType: 'image/jpeg' },
  ]);
  const res = await app.inject({
    method: 'PUT',
    url: `/api/posts/${postId}/images`,
    headers: { ...form.headers, origin: TEST_APP_URL },
    cookies: { [COOKIE]: staff.cookie },
    payload: form.payload,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ fileId: string }>().fileId;
}

const setPublic = async (postId: string, isPublic: boolean) => {
  const res = await f.call('PATCH', `/api/posts/${postId}`, staff, { isPublic });
  expect(res.statusCode, res.body).toBe(200);
};

const imagesOf = (postId: string) =>
  db()
    .select({ fileId: postImages.fileId, publicFileId: postImages.publicFileId })
    .from(postImages)
    .where(eq(postImages.postId, postId))
    .orderBy(asc(postImages.position));

async function copyRows(ids: string[]) {
  if (ids.length === 0) return [];
  return db().select().from(files).where(inArray(files.id, ids));
}

const readPublic = (storageKey: string) => readFile(join(storageDir, 'public', storageKey));
const media = (fileId: string) =>
  app.inject({ method: 'GET', url: `/api/public/media/${fileId}`, remoteAddress: '10.1.1.1' });

/** The copies of a post: each image has one, a public site image whose object holds no EXIF. */
async function expectCopies(postId: string, count: number) {
  const images = await imagesOf(postId);
  expect(images).toHaveLength(count);
  const copyIds = images.map((image) => image.publicFileId);
  for (const id of copyIds) expect(id).toEqual(expect.any(String));
  const rows = await copyRows(copyIds as string[]);
  expect(rows).toHaveLength(count);
  for (const row of rows) {
    expect(row).toMatchObject({ kind: 'site_image', isPublic: true, bucket: 'local-public' });
    const bytes = await readPublic(row.storageKey);
    expect(bytes.includes(EXIF_MARKER)).toBe(false);
    expect((await sharp(bytes).metadata()).exif).toBeUndefined();
    expect((await media(row.id)).statusCode).toBe(200);
  }
  return rows;
}

/** No copy left: columns cleared, rows deleted, objects gone, media 404. */
async function expectNoCopies(postId: string, previous: { id: string; storageKey: string }[]) {
  for (const image of await imagesOf(postId)) expect(image.publicFileId).toBeNull();
  expect(await copyRows(previous.map((row) => row.id))).toEqual([]);
  for (const row of previous) {
    await expect(readPublic(row.storageKey)).rejects.toThrow();
    expect((await media(row.id)).statusCode).toBe(404);
  }
}

describe('public copy of post images', () => {
  it('copies every image without metadata when a private post becomes public', async () => {
    const postId = await createPost(false);
    const privateIds = [await upload(postId), await upload(postId)];
    for (const image of await imagesOf(postId)) expect(image.publicFileId).toBeNull();
    const privateImages = async () =>
      Promise.all(
        (await Promise.all(privateIds.map((id) => copyRows([id])))).flat().map(async (row) => ({
          row,
          bytes: await readFile(join(storageDir, row.storageKey)),
        })),
      );
    const before = await privateImages();

    await setPublic(postId, true);

    const copies = await expectCopies(postId, 2);
    // The private images are untouched: same rows, same bytes.
    expect(before).toHaveLength(2);
    for (const { row } of before) {
      expect(row).toMatchObject({ kind: 'post_image', isPublic: false });
    }
    expect(await privateImages()).toEqual(before);
    expect(copies.map((row) => row.id)).not.toContain(privateIds[0]);
  });

  it('copies an image uploaded to a post that is already public', async () => {
    const postId = await createPost(true);
    await upload(postId);
    await expectCopies(postId, 1);
  });

  it('makes no copy for a private post', async () => {
    const postId = await createPost(false);
    await upload(postId);
    for (const image of await imagesOf(postId)) expect(image.publicFileId).toBeNull();
  });

  it('removes the copies when the post stops being public, and copies again when it is public again', async () => {
    const postId = await createPost(true);
    await upload(postId);
    await upload(postId);
    const first = await expectCopies(postId, 2);

    await setPublic(postId, false);
    await expectNoCopies(postId, first);

    await setPublic(postId, true);
    const second = await expectCopies(postId, 2);
    for (const row of second) expect(first.map((old) => old.id)).not.toContain(row.id);
  });

  it('keeps the same copies when a public post is edited and stays public', async () => {
    const postId = await createPost(true);
    await upload(postId);
    const before = await expectCopies(postId, 1);
    const res = await f.call('PATCH', `/api/posts/${postId}`, staff, { title: 'Novo título' });
    expect(res.statusCode).toBe(200);
    const after = await expectCopies(postId, 1);
    expect(after.map((row) => row.id)).toEqual(before.map((row) => row.id));
  });

  it('removes the copies when a public post is deleted', async () => {
    const postId = await createPost(true);
    await upload(postId);
    const copies = await expectCopies(postId, 1);

    const res = await f.call('DELETE', `/api/posts/${postId}`, staff);
    expect(res.statusCode).toBe(204);

    await expectNoCopies(postId, copies);
    const [row] = await db().select().from(posts).where(eq(posts.id, postId));
    expect(row?.deletedAt).not.toBeNull();
  });

  it('removes the copy of an image removed from a public post, and only that one', async () => {
    const postId = await createPost(true);
    const removedId = await upload(postId);
    await upload(postId);
    const copies = await expectCopies(postId, 2);
    const [removedImage] = (await imagesOf(postId)).filter((image) => image.fileId === removedId);
    const removedCopy = copies.find((row) => row.id === removedImage!.publicFileId)!;
    const keptCopy = copies.find((row) => row.id !== removedImage!.publicFileId)!;

    const res = await f.call('DELETE', `/api/posts/${postId}/images/${removedId}`, staff);
    expect(res.statusCode).toBe(204);

    expect(await copyRows([removedCopy.id])).toEqual([]);
    await expect(readPublic(removedCopy.storageKey)).rejects.toThrow();
    expect((await media(removedCopy.id)).statusCode).toBe(404);
    expect((await media(keptCopy.id)).statusCode).toBe(200);
    await expectCopies(postId, 1);
  });

  it('still lets only management and admin set the public flag', async () => {
    const coach = await f.caller(['coach']);
    const groupId = await f.createGroup(coach);
    const created = await f.call('POST', '/api/posts', coach, {
      type: 'news',
      title: 'Coach',
      body: 'Corpo',
      targets: [{ kind: 'group', groupId }],
    });
    expect(created.statusCode).toBe(201);
    const postId = created.json<{ id: string }>().id;
    const res = await f.call('PATCH', `/api/posts/${postId}`, coach, { isPublic: true });
    expect(res.statusCode).toBe(403);
    const [row] = await db().select().from(posts).where(eq(posts.id, postId));
    expect(row?.isPublic).toBe(false);
  });
});

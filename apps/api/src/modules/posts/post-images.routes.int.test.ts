import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PostTarget } from '@escolinha/shared';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { fixtures, multipartForm, type FormPart } from '../../../test/helpers/files.js';
import { samePicture } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  auditLogs,
  files,
  groupCoaches,
  postImages,
  posts,
  postTargets,
} from '../../db/schema/index.js';
import { FILE_CSP } from '../files/files.plugin.js';

// Post images API (M8-8, M8 spec M8-D6, §4.1, §5): upload, unlink and stream with content
// sniffing, 5 MB cap, 6-image limit, contiguous positions, audience isolation and audit.

const COOKIE = 'jp_session';
const MB = 1024 * 1024;
const NOW = new Date('2026-12-10T15:00:00.000Z');
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

/** Minimal valid RIFF/WEBP image (1x1 lossless). */
const WEBP_FIXTURE = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64');

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'post-images');
const { call, caller, athleteCaller, guardianOf, createGroup, addMember } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-post-images-'));
  app = await buildApp({
    config: testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir }),
    db: connection.db,
    now: () => NOW,
  });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

async function createPostRow(
  authorUserId: string,
  targets: readonly PostTarget[],
  overrides: Partial<typeof posts.$inferInsert> = {},
): Promise<string> {
  const [row] = await db()
    .insert(posts)
    .values({
      type: 'notice',
      title: 'Aviso com imagens',
      body: 'Corpo secreto do aviso',
      authorUserId,
      ...overrides,
    })
    .returning({ id: posts.id });
  const postId = row!.id;
  if (targets.length > 0) {
    await db()
      .insert(postTargets)
      .values(
        targets.map((t) => ({
          postId,
          kind: t.kind,
          role: t.kind === 'role' ? t.role : null,
          groupId: t.kind === 'group' ? t.groupId : null,
          athleteId: t.kind === 'athlete' ? t.athleteId : null,
        })),
      );
  }
  return postId;
}

function uploadImage(postId: string, who: Caller | null, parts: FormPart[]) {
  const form = multipartForm(parts);
  return app.inject({
    method: 'PUT',
    url: `/api/posts/${postId}/images`,
    headers: { ...form.headers, origin: TEST_APP_URL },
    ...(who ? { cookies: { [COOKIE]: who.cookie } } : {}),
    payload: form.payload,
  });
}

async function listDbImages(postId: string) {
  return db()
    .select({
      fileId: postImages.fileId,
      position: postImages.position,
      caption: postImages.caption,
    })
    .from(postImages)
    .where(eq(postImages.postId, postId))
    .orderBy(asc(postImages.position));
}

async function latestPostAudit(postId: string) {
  const [row] = await db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'post'), eq(auditLogs.entityId, postId)))
    .orderBy(desc(auditLogs.id))
    .limit(1);
  return row;
}

describe('Post images API — authentication (401)', () => {
  it('rejects upload, unlink and stream without a session', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    const putRes = await uploadImage(postId, null, [
      { name: 'file', filename: 'foto.png', content: fixtures.png(), contentType: 'image/png' },
    ]);
    expect(putRes.statusCode).toBe(401);

    const delRes = await call('DELETE', `/api/posts/${postId}/images/${UNKNOWN}`, null);
    expect(delRes.statusCode).toBe(401);

    const getRes = await call('GET', `/api/posts/${postId}/images/${UNKNOWN}`, null);
    expect(getRes.statusCode).toBe(401);
  });
});

describe('Post images API — upload validation, content sniffing and size cap', () => {
  it('accepts JPEG, PNG and WebP, detects MIME from content, and hydrates GET /posts and GET /posts/:id', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    const pngRes = await uploadImage(postId, staff, [
      {
        name: 'file',
        filename: 'errado.jpg',
        content: fixtures.png(),
        contentType: 'image/jpeg',
      },
      { name: 'caption', value: '  Largada dos 100m  ' },
    ]);
    expect(pngRes.statusCode).toBe(201);
    const first = pngRes.json<{ fileId: string; position: number; caption: string | null }>();
    expect(first.position).toBe(0);
    expect(first.caption).toBe('Largada dos 100m');

    const [storedPng] = await db().select().from(files).where(eq(files.id, first.fileId));
    expect(storedPng?.kind).toBe('post_image');
    expect(storedPng?.mimeType).toBe('image/png');

    const jpegRes = await uploadImage(postId, staff, [
      { name: 'file', filename: 'pista.jpg', content: fixtures.jpeg(), contentType: 'image/jpeg' },
    ]);
    expect(jpegRes.statusCode).toBe(201);
    const second = jpegRes.json<{ fileId: string; position: number; caption: string | null }>();
    expect(second.position).toBe(1);
    expect(second.caption).toBeNull();

    const webpRes = await uploadImage(postId, staff, [
      { name: 'file', filename: 'podio.webp', content: WEBP_FIXTURE, contentType: 'image/webp' },
      { name: 'caption', value: 'Pódio' },
    ]);
    expect(webpRes.statusCode).toBe(201);
    const third = webpRes.json<{ fileId: string; position: number; caption: string | null }>();
    expect(third.position).toBe(2);
    expect(third.caption).toBe('Pódio');

    const detailRes = await call('GET', `/api/posts/${postId}`, staff);
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json<{
      images: Array<{ fileId: string; position: number; caption: string | null }>;
    }>();
    expect(detail.images).toEqual([first, second, third]);

    const listRes = await call('GET', '/api/posts', staff);
    expect(listRes.statusCode).toBe(200);
    const item = listRes
      .json<{
        items: Array<{ id: string; firstImage: { fileId: string; caption: string | null } | null }>;
      }>()
      .items.find((p) => p.id === postId);
    expect(item?.firstImage).toEqual({ fileId: first.fileId, caption: 'Largada dos 100m' });
  });

  it('refuses a PDF renamed .png, HTML and random bytes with 415 file_type_not_allowed, storing nothing', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    for (const [label, bytes] of [
      ['PDF renamed .png', fixtures.pdf()],
      ['HTML renamed .png', fixtures.html()],
      ['random bytes', fixtures.random(1024)],
    ] as const) {
      const res = await uploadImage(postId, staff, [
        { name: 'file', filename: 'disfarcado.png', content: bytes, contentType: 'image/png' },
      ]);
      expect(res.statusCode, label).toBe(415);
      expect(errorOf(res).code, label).toBe('file_type_not_allowed');
    }

    expect(await listDbImages(postId)).toHaveLength(0);
  });

  it('refuses an image larger than 5 MB with 413 file_too_large, storing nothing', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    const oversized = Buffer.concat([fixtures.png(), Buffer.alloc(5 * MB + 1, 0)]);
    const res = await uploadImage(postId, staff, [
      { name: 'file', filename: 'grande.png', content: oversized, contentType: 'image/png' },
    ]);
    expect(res.statusCode).toBe(413);
    expect(errorOf(res).code).toBe('file_too_large');
    expect(await listDbImages(postId)).toHaveLength(0);
  });

  it('rejects invalid caption (> 200 chars), invalid position, or missing file with 400', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    const longCaption = await uploadImage(postId, staff, [
      { name: 'file', filename: 'ok.png', content: fixtures.png(), contentType: 'image/png' },
      { name: 'caption', value: 'a'.repeat(201) },
    ]);
    expect(longCaption.statusCode).toBe(400);

    const badPosition = await uploadImage(postId, staff, [
      { name: 'file', filename: 'ok.png', content: fixtures.png(), contentType: 'image/png' },
      { name: 'position', value: '6' },
    ]);
    expect(badPosition.statusCode).toBe(400);

    const negPosition = await uploadImage(postId, staff, [
      { name: 'file', filename: 'ok.png', content: fixtures.png(), contentType: 'image/png' },
      { name: 'position', value: '-1' },
    ]);
    expect(negPosition.statusCode).toBe(400);

    const missingFile = await uploadImage(postId, staff, [
      { name: 'caption', value: 'Sem arquivo' },
    ]);
    expect(missingFile.statusCode).toBe(400);

    const nulCaption = await uploadImage(postId, staff, [
      { name: 'file', filename: 'ok.png', content: fixtures.png(), contentType: 'image/png' },
      { name: 'caption', value: 'legenda\u0000invalida' },
    ]);
    expect(nulCaption.statusCode).toBe(400);
    expect(errorOf(nulCaption).code).toBe('validation_failed');

    expect(await listDbImages(postId)).toHaveLength(0);
  });
});

describe('Post images API — 6-image limit, positioning and unlink', () => {
  it('allows 6 images and rejects the 7th with 409 too_many_images', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    for (let i = 0; i < 6; i++) {
      const res = await uploadImage(postId, staff, [
        {
          name: 'file',
          filename: `img-${i}.png`,
          content: fixtures.png(),
          contentType: 'image/png',
        },
      ]);
      expect(res.statusCode).toBe(201);
      expect(res.json<{ position: number }>().position).toBe(i);
    }

    const seventh = await uploadImage(postId, staff, [
      { name: 'file', filename: 'img-6.png', content: fixtures.png(), contentType: 'image/png' },
    ]);
    expect(seventh.statusCode).toBe(409);
    expect(errorOf(seventh).code).toBe('too_many_images');
    expect(await listDbImages(postId)).toHaveLength(6);
  });

  it('inserts at an explicit position and shifts existing images cleanly', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    const a = (
      await uploadImage(postId, staff, [
        { name: 'file', filename: 'a.png', content: fixtures.png(), contentType: 'image/png' },
        { name: 'caption', value: 'A' },
      ])
    ).json<{ fileId: string }>();

    const b = (
      await uploadImage(postId, staff, [
        { name: 'file', filename: 'b.png', content: fixtures.png(), contentType: 'image/png' },
        { name: 'caption', value: 'B' },
      ])
    ).json<{ fileId: string }>();

    const inserted = await uploadImage(postId, staff, [
      { name: 'file', filename: 'c.png', content: fixtures.png(), contentType: 'image/png' },
      { name: 'caption', value: 'C' },
      { name: 'position', value: '1' },
    ]);
    expect(inserted.statusCode).toBe(201);
    const c = inserted.json<{ fileId: string; position: number }>();
    expect(c.position).toBe(1);

    const rows = await listDbImages(postId);
    expect(rows).toEqual([
      { fileId: a.fileId, position: 0, caption: 'A' },
      { fileId: c.fileId, position: 1, caption: 'C' },
      { fileId: b.fileId, position: 2, caption: 'B' },
    ]);
  });

  it('clamps a position beyond the end so positions stay contiguous with no gap', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    const firstRes = await uploadImage(postId, staff, [
      { name: 'file', filename: 'first.png', content: fixtures.png(), contentType: 'image/png' },
      { name: 'caption', value: 'Primeira' },
    ]);
    expect(firstRes.statusCode).toBe(201);
    const first = firstRes.json<{ fileId: string }>();

    const beyondRes = await uploadImage(postId, staff, [
      { name: 'file', filename: 'second.png', content: fixtures.png(), contentType: 'image/png' },
      { name: 'caption', value: 'Segunda' },
      { name: 'position', value: '5' },
    ]);
    expect(beyondRes.statusCode).toBe(201);
    const second = beyondRes.json<{ fileId: string; position: number; caption: string | null }>();
    expect(second.position).toBe(1);

    expect(await listDbImages(postId)).toEqual([
      { fileId: first.fileId, position: 0, caption: 'Primeira' },
      { fileId: second.fileId, position: 1, caption: 'Segunda' },
    ]);
  });

  it('unlinks a middle image, leaves the files row intact, and keeps remaining positions contiguous', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    const ids: string[] = [];
    for (const label of ['primeira', 'segunda', 'terceira']) {
      const res = await uploadImage(postId, staff, [
        {
          name: 'file',
          filename: `${label}.png`,
          content: fixtures.png(),
          contentType: 'image/png',
        },
        { name: 'caption', value: label },
      ]);
      expect(res.statusCode).toBe(201);
      ids.push(res.json<{ fileId: string }>().fileId);
    }

    const delRes = await call('DELETE', `/api/posts/${postId}/images/${ids[1]}`, staff);
    expect(delRes.statusCode).toBe(204);

    // Remaining positions are unique and contiguous: 0, 1.
    const rows = await listDbImages(postId);
    expect(rows).toEqual([
      { fileId: ids[0], position: 0, caption: 'primeira' },
      { fileId: ids[2], position: 1, caption: 'terceira' },
    ]);

    // File row stays in `files` per M8-D6.
    const [keptFile] = await db().select().from(files).where(eq(files.id, ids[1]!));
    expect(keptFile).toBeDefined();

    // Unlinking an unknown fileId or a file belonging to another post returns 404.
    const otherPostId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);
    const otherImg = (
      await uploadImage(otherPostId, staff, [
        { name: 'file', filename: 'other.png', content: fixtures.png(), contentType: 'image/png' },
      ])
    ).json<{ fileId: string }>();

    expect(
      (await call('DELETE', `/api/posts/${postId}/images/${otherImg.fileId}`, staff)).statusCode,
    ).toBe(404);
    expect((await call('DELETE', `/api/posts/${postId}/images/${UNKNOWN}`, staff)).statusCode).toBe(
      404,
    );
  });

  it('sets editedAt and updatedAt on the post when adding or removing an image', async () => {
    const staff = await caller(['management']);
    const earlier = new Date('2026-12-10T14:00:00.000Z');
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }], {
      createdAt: earlier,
      updatedAt: earlier,
      editedAt: null,
    });

    const uploadRes = await uploadImage(postId, staff, [
      { name: 'file', filename: 'foto.png', content: fixtures.png(), contentType: 'image/png' },
    ]);
    expect(uploadRes.statusCode).toBe(201);
    const { fileId } = uploadRes.json<{ fileId: string }>();

    const [afterUploadRow] = await db()
      .select({ editedAt: posts.editedAt, updatedAt: posts.updatedAt })
      .from(posts)
      .where(eq(posts.id, postId));
    expect(afterUploadRow?.editedAt).toEqual(NOW);
    expect(afterUploadRow?.updatedAt).toEqual(NOW);

    const detailAfterUpload = await call('GET', `/api/posts/${postId}`, staff);
    expect(detailAfterUpload.statusCode).toBe(200);
    expect(detailAfterUpload.json<{ editedAt: string | null }>().editedAt).toBe(NOW.toISOString());

    // Reset timestamps to verify removal independently sets editedAt and updatedAt.
    await db()
      .update(posts)
      .set({ editedAt: null, updatedAt: earlier })
      .where(eq(posts.id, postId));

    const delRes = await call('DELETE', `/api/posts/${postId}/images/${fileId}`, staff);
    expect(delRes.statusCode).toBe(204);

    const [afterRemoveRow] = await db()
      .select({ editedAt: posts.editedAt, updatedAt: posts.updatedAt })
      .from(posts)
      .where(eq(posts.id, postId));
    expect(afterRemoveRow?.editedAt).toEqual(NOW);
    expect(afterRemoveRow?.updatedAt).toEqual(NOW);

    const detailAfterRemove = await call('GET', `/api/posts/${postId}`, staff);
    expect(detailAfterRemove.statusCode).toBe(200);
    expect(detailAfterRemove.json<{ editedAt: string | null }>().editedAt).toBe(NOW.toISOString());
  });
});

describe('Post images API — streaming, headers and audience isolation', () => {
  it('streams image bytes with private headers and stored Content-Type to someone in the audience', async () => {
    const staff = await caller(['management']);
    const athlete = await athleteCaller();
    const guardian = await guardianOf(athlete.athleteId);
    const postId = await createPostRow(staff.userId, [
      { kind: 'athlete', athleteId: athlete.athleteId },
    ]);

    const pngBytes = fixtures.png();
    const uploaded = (
      await uploadImage(postId, staff, [
        { name: 'file', filename: 'mentira.jpg', content: pngBytes, contentType: 'image/jpeg' },
      ])
    ).json<{ fileId: string }>();

    const res = await call('GET', `/api/posts/${postId}/images/${uploaded.fileId}`, guardian);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBe(FILE_CSP);
    const [stored] = await db().select().from(files).where(eq(files.id, uploaded.fileId));
    const object = await readFile(join(storageDir, stored!.storageKey));
    expect(res.rawPayload.equals(object)).toBe(true);
    expect(await samePicture(res.rawPayload, pngBytes)).toBe(true);
  });

  it('returns 404 on stream for a guardian of another athlete, an inactive athlete, a deleted post, or a mismatched fileId', async () => {
    const staff = await caller(['management']);
    const athleteA = await athleteCaller();
    const guardianA = await guardianOf(athleteA.athleteId);
    const athleteB = await athleteCaller();
    const inactiveAthlete = await athleteCaller();
    await db()
      .update(athletes)
      .set({ status: 'inactive' })
      .where(eq(athletes.id, inactiveAthlete.athleteId));

    const postForB = await createPostRow(staff.userId, [
      { kind: 'athlete', athleteId: athleteB.athleteId },
    ]);
    const imgB = (
      await uploadImage(postForB, staff, [
        { name: 'file', filename: 'b.png', content: fixtures.png(), contentType: 'image/png' },
      ])
    ).json<{ fileId: string }>();

    // Guardian of athlete A cannot stream an image of a post aimed at athlete B.
    const wrongGuardian = await call(
      'GET',
      `/api/posts/${postForB}/images/${imgB.fileId}`,
      guardianA,
    );
    expect(wrongGuardian.statusCode).toBe(404);

    // Inactive athlete cannot stream an image of a post aimed at them.
    const postForInactive = await createPostRow(staff.userId, [
      { kind: 'athlete', athleteId: inactiveAthlete.athleteId },
    ]);
    const imgInactive = (
      await uploadImage(postForInactive, staff, [
        { name: 'file', filename: 'in.png', content: fixtures.png(), contentType: 'image/png' },
      ])
    ).json<{ fileId: string }>();
    const inactiveRes = await call(
      'GET',
      `/api/posts/${postForInactive}/images/${imgInactive.fileId}`,
      inactiveAthlete,
    );
    expect(inactiveRes.statusCode).toBe(404);

    // Mismatched fileId (image belongs to another post) returns 404.
    const mismatched = await call(
      'GET',
      `/api/posts/${postForInactive}/images/${imgB.fileId}`,
      staff,
    );
    expect(mismatched.statusCode).toBe(404);

    // Deleted post serves 404 even to management.
    await db()
      .update(posts)
      .set({ deletedAt: NOW, deletedBy: staff.userId })
      .where(eq(posts.id, postForB));
    const deletedRes = await call('GET', `/api/posts/${postForB}/images/${imgB.fileId}`, staff);
    expect(deletedRes.statusCode).toBe(404);
  });
});

describe('Post images API — RBAC, coach scope (M8-D3) and audit (M8-D15)', () => {
  it('allows a coach to upload and unlink on their own in-scope post, and records post.update audit without body', async () => {
    const coach = await caller(['coach']);
    const groupId = await createGroup(coach);
    const postId = await createPostRow(coach.userId, [{ kind: 'group', groupId }]);

    const uploaded = await uploadImage(postId, coach, [
      { name: 'file', filename: 'treino.png', content: fixtures.png(), contentType: 'image/png' },
    ]);
    expect(uploaded.statusCode).toBe(201);
    const { fileId } = uploaded.json<{ fileId: string }>();

    const uploadAudit = await latestPostAudit(postId);
    expect(uploadAudit?.action).toBe('post.update');
    expect(JSON.stringify(uploadAudit?.changes)).not.toContain('Corpo secreto do aviso');

    const removed = await call('DELETE', `/api/posts/${postId}/images/${fileId}`, coach);
    expect(removed.statusCode).toBe(204);

    const removeAudit = await latestPostAudit(postId);
    expect(removeAudit?.action).toBe('post.update');
    expect(removeAudit?.id).not.toBe(uploadAudit?.id);
    expect(JSON.stringify(removeAudit?.changes)).not.toContain('Corpo secreto do aviso');
  });

  it('refuses a coach outside M8-D3 scope (everyone target or lost group) with 403 and leaves DB unchanged', async () => {
    const staff = await caller(['management']);
    const coach = await caller(['coach']);
    const groupId = await createGroup(coach);

    // Coach's own post aimed at `everyone` (outside M8-D3 scope).
    const everyonePostId = await createPostRow(coach.userId, [{ kind: 'everyone' }]);
    const seededImg = (
      await uploadImage(everyonePostId, staff, [
        { name: 'file', filename: 'seed.png', content: fixtures.png(), contentType: 'image/png' },
      ])
    ).json<{ fileId: string }>();

    const upEveryone = await uploadImage(everyonePostId, coach, [
      { name: 'file', filename: 'nope.png', content: fixtures.png(), contentType: 'image/png' },
    ]);
    expect(upEveryone.statusCode).toBe(403);
    const delEveryone = await call(
      'DELETE',
      `/api/posts/${everyonePostId}/images/${seededImg.fileId}`,
      coach,
    );
    expect(delEveryone.statusCode).toBe(403);
    expect(await listDbImages(everyonePostId)).toHaveLength(1);

    // Coach loses the group they previously coached.
    const groupPostId = await createPostRow(coach.userId, [{ kind: 'group', groupId }]);
    const groupImg = (
      await uploadImage(groupPostId, coach, [
        { name: 'file', filename: 'before.png', content: fixtures.png(), contentType: 'image/png' },
      ])
    ).json<{ fileId: string }>();

    await db()
      .delete(groupCoaches)
      .where(and(eq(groupCoaches.groupId, groupId), eq(groupCoaches.coachId, coach.coachId!)));

    const upLost = await uploadImage(groupPostId, coach, [
      { name: 'file', filename: 'after.png', content: fixtures.png(), contentType: 'image/png' },
    ]);
    expect(upLost.statusCode).toBe(403);
    const delLost = await call(
      'DELETE',
      `/api/posts/${groupPostId}/images/${groupImg.fileId}`,
      coach,
    );
    expect(delLost.statusCode).toBe(403);
    expect(await listDbImages(groupPostId)).toHaveLength(1);
  });

  it('refuses family members (athlete and guardian) on upload and unlink with 403 and leaves DB unchanged', async () => {
    const staff = await caller(['management']);
    const coach = await caller(['coach']);
    const groupId = await createGroup(coach);
    const athlete = await athleteCaller();
    await addMember(groupId, athlete.athleteId);
    const guardian = await guardianOf(athlete.athleteId);

    const postId = await createPostRow(staff.userId, [{ kind: 'group', groupId }]);
    const img = (
      await uploadImage(postId, staff, [
        { name: 'file', filename: 'ok.png', content: fixtures.png(), contentType: 'image/png' },
      ])
    ).json<{ fileId: string }>();

    for (const member of [athlete, guardian]) {
      const up = await uploadImage(postId, member, [
        { name: 'file', filename: 'nope.png', content: fixtures.png(), contentType: 'image/png' },
      ]);
      expect(up.statusCode).toBe(403);

      const del = await call('DELETE', `/api/posts/${postId}/images/${img.fileId}`, member);
      expect(del.statusCode).toBe(403);
    }

    expect(await listDbImages(postId)).toHaveLength(1);
  });
});

async function countStoredObjects(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      total += await countStoredObjects(join(dir, entry.name));
    } else if (entry.isFile()) {
      total += 1;
    }
  }
  return total;
}

describe('Post images API — concurrency slot (429) and rollback cleanup', () => {
  it('holds the upload concurrency slot until the transaction finishes and answers 429 on the 4th concurrent upload', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    const gate = postgres(database.url, { max: 2 });
    const holder = await gate.reserve();
    let fourthSettled = false;
    let firstThreePromises: Array<ReturnType<typeof uploadImage>>;
    let fourthPromise: ReturnType<typeof uploadImage>;

    try {
      await holder`begin`;
      await holder`select id from posts where id = ${postId}::uuid for update`;

      const sendOne = (idx: number) =>
        uploadImage(postId, staff, [
          {
            name: 'file',
            filename: `slot-${idx}.png`,
            content: fixtures.png(),
            contentType: 'image/png',
          },
        ]);

      firstThreePromises = [sendOne(1), sendOne(2), sendOne(3)];

      await vi.waitFor(
        async () => {
          const [row] = await gate<{ n: number }[]>`
            select count(*)::int as n from pg_stat_activity
            where datname = current_database() and wait_event_type = 'Lock'
          `;
          expect(row?.n).toBe(3);
        },
        { timeout: 5000, interval: 20 },
      );

      fourthPromise = sendOne(4);
      void fourthPromise.finally(() => {
        fourthSettled = true;
      });

      await vi.waitFor(
        async () => {
          if (fourthSettled) return;
          const [row] = await gate<{ n: number }[]>`
            select count(*)::int as n from pg_stat_activity
            where datname = current_database() and wait_event_type = 'Lock'
          `;
          expect(row?.n).toBe(4);
        },
        { timeout: 5000, interval: 20 },
      );
    } finally {
      await holder`rollback`.catch(() => undefined);
      holder.release();
      await gate.end();
    }

    const [firstThree, fourth] = await Promise.all([
      Promise.all(firstThreePromises),
      fourthPromise,
    ]);

    expect(firstThree.map((r) => r.statusCode)).toEqual([201, 201, 201]);
    expect(fourth.statusCode).toBe(429);
    expect(errorOf(fourth).code).toBe('rate_limited');
    expect(await listDbImages(postId)).toHaveLength(3);
  });

  it('removes the stored file object when the DB transaction fails after storeUpload', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);
    const beforeCount = await countStoredObjects(storageDir);

    await db().execute(
      sql.raw(`
      create or replace function fail_post_image_insert_test() returns trigger as $$
      begin
        if new.post_id = '${postId}'::uuid then
          raise exception 'simulated post_images insert failure';
        end if;
        return new;
      end;
      $$ language plpgsql;
    `),
    );
    await db().execute(
      sql.raw(`
      create trigger fail_post_image_insert_test_trg
      before insert on post_images
      for each row execute function fail_post_image_insert_test();
    `),
    );

    try {
      const res = await uploadImage(postId, staff, [
        {
          name: 'file',
          filename: 'rollback.png',
          content: fixtures.png(),
          contentType: 'image/png',
        },
      ]);
      expect(res.statusCode).toBe(500);
    } finally {
      await db().execute(
        sql.raw('drop trigger if exists fail_post_image_insert_test_trg on post_images;'),
      );
      await db().execute(sql.raw('drop function if exists fail_post_image_insert_test();'));
    }

    expect(await listDbImages(postId)).toHaveLength(0);
    expect(await countStoredObjects(storageDir)).toBe(beforeCount);
  });
});

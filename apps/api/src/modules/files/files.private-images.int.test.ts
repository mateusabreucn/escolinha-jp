import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { fixtures, multipartForm, type FormPart } from '../../../test/helpers/files.js';
import {
  animatedPng,
  animatedWebp,
  corruptJpeg,
  decompressionBomb,
  leakyPhoto,
  leaksIn,
  noisyJpeg,
  PHOTO_MIME,
  pictureOf,
  plainImage,
  type PhotoFormat,
} from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  attendanceJustifications,
  files,
  people,
  postImages,
  posts,
  postTargets,
} from '../../db/schema/index.js';

// Private photos carry no metadata (DEV-357): what the four routes that take a photo (post image,
// athlete photo, own photo, justification) leave in storage, read back byte by byte.

const COOKIE = 'jp_session';
/** 12:00 in Rio Verde on 2026-12-01: a justification for November is still accepted. */
const NOW = new Date('2026-12-01T15:00:00Z');
const MB = 1024 * 1024;

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
let staff: Caller;
const db = () => connection.db;
const f = feedbackFixtures(db, () => app, 'private-images');

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-private-images-'));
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

function send(method: 'PUT' | 'POST', url: string, who: Caller, parts: FormPart[]) {
  const { payload, headers } = multipartForm(parts);
  return app.inject({
    method,
    url,
    headers: { ...headers, origin: TEST_APP_URL },
    cookies: { [COOKIE]: who.cookie },
    payload,
  });
}

/** One place a photo is sent to: a new post, athlete, person or absence. */
interface Target {
  send(content: Buffer): Promise<LightMyRequestResponse>;
  /** The file the place shows now, or null. */
  fileId(): Promise<string | null>;
}

async function createPost(isPublic = false): Promise<string> {
  const [post] = await db()
    .insert(posts)
    .values({ type: 'notice', title: 'Aviso', body: 'Corpo', authorUserId: staff.userId, isPublic })
    .returning({ id: posts.id });
  await db().insert(postTargets).values({ postId: post!.id, kind: 'everyone' });
  return post!.id;
}

const sendPostImage = (postId: string, content: Buffer) =>
  send('PUT', `/api/posts/${postId}/images`, staff, [{ name: 'file', filename: 'foto', content }]);

async function postTarget(): Promise<Target> {
  const postId = await createPost();
  return {
    send: (content) => sendPostImage(postId, content),
    async fileId() {
      const [row] = await db()
        .select({ fileId: postImages.fileId })
        .from(postImages)
        .where(eq(postImages.postId, postId))
        .orderBy(desc(postImages.position))
        .limit(1);
      return row?.fileId ?? null;
    },
  };
}

async function photoOf(personId: string): Promise<string | null> {
  const [row] = await db()
    .select({ fileId: people.photoFileId })
    .from(people)
    .where(eq(people.id, personId));
  return row!.fileId;
}

async function athletePhotoTarget(): Promise<Target> {
  const athleteId = await f.createAthlete();
  const [athlete] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  return {
    send: (content) =>
      send('PUT', `/api/athletes/${athleteId}/photo`, staff, [
        { name: 'photo', filename: 'foto', content },
      ]),
    fileId: () => photoOf(athlete!.personId),
  };
}

async function ownPhotoTarget(): Promise<Target> {
  const who = await f.caller();
  return {
    send: (content) =>
      send('PUT', '/api/me/photo', who, [{ name: 'photo', filename: 'foto', content }]),
    fileId: () => photoOf(who.personId),
  };
}

async function justificationTarget(): Promise<Target> {
  const athleteId = await f.createAthlete();
  const guardian = await f.guardianOf(athleteId);
  return {
    send: (content) =>
      send('POST', `/api/athletes/${athleteId}/attendance/justifications`, guardian, [
        { name: 'fromDate', value: '2026-11-20' },
        { name: 'toDate', value: '2026-11-22' },
        { name: 'reason', value: 'Consulta' },
        { name: 'file', filename: 'atestado', content },
      ]),
    async fileId() {
      const [row] = await db()
        .select({ fileId: attendanceJustifications.fileId })
        .from(attendanceJustifications)
        .where(eq(attendanceJustifications.athleteId, athleteId))
        .orderBy(desc(attendanceJustifications.submittedAt))
        .limit(1);
      return row?.fileId ?? null;
    },
  };
}

/** The `files` row and the object of what the target shows now. */
async function storedFor(target: Target) {
  const fileId = await target.fileId();
  if (fileId === null) throw new Error('the target has no file');
  return storedFile(fileId);
}

async function storedFile(fileId: string) {
  const [row] = await db().select().from(files).where(eq(files.id, fileId));
  return { row: row!, bytes: await readFile(join(storageDir, row!.storageKey)) };
}

async function sentTo(target: Target, content: Buffer) {
  const response = await target.send(content);
  expect(response.statusCode, response.body).toBeGreaterThanOrEqual(200);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return storedFor(target);
}

async function everythingStored() {
  const entries = await readdir(storageDir, { recursive: true, withFileTypes: true });
  return {
    objects: entries.filter((entry) => entry.isFile()).length,
    rows: (await db().select({ id: files.id }).from(files)).length,
  };
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

const PHOTO_REFUSAL = 'Tipo de arquivo não permitido. Envie um arquivo JPEG, PNG ou WEBP.';

describe.each([
  {
    route: 'PUT /posts/:id/images',
    kind: 'post_image',
    newTarget: postTarget,
    formats: ['jpeg', 'png', 'webp'],
    refusal: { status: 415, message: PHOTO_REFUSAL },
  },
  {
    route: 'PUT /athletes/:id/photo',
    kind: 'athlete_photo',
    newTarget: athletePhotoTarget,
    formats: ['jpeg', 'png', 'webp'],
    refusal: { status: 400, message: PHOTO_REFUSAL },
  },
  {
    route: 'PUT /me/photo',
    kind: 'athlete_photo',
    newTarget: ownPhotoTarget,
    formats: ['jpeg', 'png', 'webp'],
    refusal: { status: 400, message: PHOTO_REFUSAL },
  },
  {
    route: 'POST /athletes/:id/attendance/justifications',
    kind: 'attendance_justification',
    newTarget: justificationTarget,
    formats: ['jpeg', 'png'],
    refusal: {
      status: 400,
      message: 'Tipo de arquivo não permitido. Envie um arquivo PDF, JPEG ou PNG.',
    },
  },
] satisfies {
  route: string;
  kind: string;
  newTarget: () => Promise<Target>;
  formats: PhotoFormat[];
  refusal: { status: number; message: string };
}[])('private photo sent through $route', ({ kind, newTarget, formats, refusal }) => {
  describe.each(formats)('as %s', (format) => {
    it('is stored without EXIF, GPS, thumbnail, XMP, IPTC or comments', async () => {
      const photo = await leakyPhoto(format);
      // The check itself works: it sees everything that was planted in the photo sent.
      expect(leaksIn(photo.bytes, photo.planted)).toEqual(
        expect.arrayContaining(Object.keys(photo.planted).map((name) => `planted ${name}`)),
      );

      const { bytes } = await sentTo(await newTarget(), photo.bytes);

      expect(leaksIn(bytes, photo.planted)).toEqual([]);
      const { exif, xmp, iptc, icc } = await sharp(bytes).metadata();
      expect({ exif, xmp, iptc, icc }).toEqual({});
    });

    it('is stored upright: the orientation is applied to the pixels', async () => {
      const photo = await leakyPhoto(format);
      expect(await pictureOf(photo.bytes)).toMatchObject({
        width: 120,
        height: 80,
        left: 'red',
        right: 'blue',
      });

      const { bytes } = await sentTo(await newTarget(), photo.bytes);

      const picture = await pictureOf(bytes);
      expect(picture).toMatchObject({ width: 80, height: 120, top: 'red', bottom: 'blue' });
      expect(picture.orientation).toBeUndefined();
    });

    it('has a row that describes the stored bytes, not the received ones', async () => {
      const photo = await leakyPhoto(format);

      const { row, bytes } = await sentTo(await newTarget(), photo.bytes);

      expect(row).toMatchObject({
        kind,
        mimeType: PHOTO_MIME[format],
        sizeBytes: bytes.length,
        sha256: sha256(bytes),
        isPublic: false,
      });
      expect((await sharp(bytes).metadata()).format).toBe(format);
      expect(row.sha256).not.toBe(sha256(photo.bytes));
    });
  });

  it('is accepted when small, and not enlarged', async () => {
    const small = await leakyPhoto('jpeg', { width: 40, height: 30, orientation: 1 });
    const { bytes } = await sentTo(await newTarget(), small.bytes);
    expect(await pictureOf(bytes)).toMatchObject({ width: 40, height: 30 });
  });

  it('keeps every pixel of a large photo, so a photographed paper stays readable', async () => {
    const large = await leakyPhoto('jpeg', { width: 4000, height: 3000, orientation: 1 });
    const { bytes } = await sentTo(await newTarget(), large.bytes);
    expect(await pictureOf(bytes)).toMatchObject({ width: 4000, height: 3000 });
  });

  it('is accepted when the stored image takes more bytes than the one received', async () => {
    const received = await noisyJpeg(1200, 900, 20);
    const { row, bytes } = await sentTo(await newTarget(), received);
    expect(bytes.length).toBeGreaterThan(received.length);
    expect(row).toMatchObject({ sizeBytes: bytes.length, sha256: sha256(bytes) });
  });

  it.each([
    ['a corrupt image', corruptJpeg],
    ['an animated WEBP', animatedWebp],
    ['an animated PNG', animatedPng],
  ])('refuses %s: no row, no object, and what was there stays', async (_name, build) => {
    const target = await newTarget();
    const previous = await sentTo(target, (await leakyPhoto('jpeg')).bytes);
    const before = await everythingStored();

    const response = await target.send(await build());

    expect(response.statusCode).toBe(refusal.status);
    expect(errorOf(response)).toEqual({ code: 'file_type_not_allowed', message: refusal.message });
    expect(await everythingStored()).toEqual(before);
    expect(await storedFor(target)).toEqual(previous);
  });

  it.each([
    ['a photo of 50 megapixels', () => plainImage('jpeg', 8160, 6120), '50', '40'],
    ['a decompression bomb', decompressionBomb, '40,6', '40'],
    [
      'a progressive photo of 27 megapixels',
      () => plainImage('jpeg progressive', 6000, 4500),
      '27',
      '25',
    ],
  ])('refuses %s, says why, and keeps what was there', async (_name, build, has, limit) => {
    const target = await newTarget();
    const previous = await sentTo(target, (await leakyPhoto('jpeg')).bytes);
    const before = await everythingStored();

    const response = await target.send(await build());

    expect(response.statusCode).toBe(refusal.status === 415 ? 413 : 400);
    expect(errorOf(response)).toEqual({
      code: 'file_too_large',
      message:
        `A foto tem pixels demais: são ${has} megapixels e o limite para este tipo de arquivo é ${limit}. ` +
        'Diminua a resolução na câmera do celular ou envie uma cópia menor da foto.',
    });
    expect(await everythingStored()).toEqual(before);
    expect(await storedFor(target)).toEqual(previous);
  });

  it.each(['jpeg', 'jpeg progressive'] as const)(
    'accepts a %s photo of 24 megapixels',
    async (writing) => {
      const { bytes } = await sentTo(await newTarget(), await plainImage(writing, 5712, 4284));
      expect(await sharp(bytes).metadata()).toMatchObject({ width: 5712, height: 4284 });
    },
  );
});

describe('a photo of a public post', () => {
  it('gets its public copy even when the stored image passes 10 MB', async () => {
    const received = await noisyJpeg(8000, 5000, 10);
    expect(received.length).toBeLessThan(5 * MB);
    const postId = await createPost(true);

    const response = await sendPostImage(postId, received);

    expect(response.statusCode, response.body).toBe(201);
    const [image] = await db().select().from(postImages).where(eq(postImages.postId, postId));
    expect((await storedFile(image!.fileId)).row.sizeBytes).toBeGreaterThan(10 * MB);
    expect(image!.publicFileId).not.toBeNull();
  });
});

describe('a justification sent as a PDF', () => {
  it('is stored byte for byte', async () => {
    const pdf = fixtures.pdf(3000);
    const { row, bytes } = await sentTo(await justificationTarget(), pdf);
    expect(bytes.equals(pdf)).toBe(true);
    expect(row).toMatchObject({
      mimeType: 'application/pdf',
      sizeBytes: pdf.length,
      sha256: sha256(pdf),
    });
  });
});

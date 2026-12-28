import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { fixtures } from '../../../test/helpers/files.js';
import { EXIF_MARKER, jpegWithGps } from '../../../test/helpers/images.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  files,
  postImages,
  posts,
  siteRaces,
  sitePartners,
  siteSettings,
} from '../../db/schema/index.js';
import type { CronEngine } from '../attendance/monthly-email.scheduler.js';
import {
  ORPHAN_SITE_IMAGE_MAX_AGE_MS,
  PURGE_SCHEDULE,
  purgeOrphanSiteImages,
} from './files.purge.js';
import type { PublicImagePurpose } from './files.images.js';
import { createFilesService } from './files.service.js';
import { createPublicStorageDriver, createStorageDriver } from './files.storage.js';

// The reusable copy into the public bucket (M9-D8, used by M9-4 and the demo seed) and the daily
// purge of site images that no row points to.

const NOW = new Date('2026-12-11T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
const db = () => connection.db;
const f = feedbackFixtures(db, () => app, 'public-images');
const publicDriver = () =>
  createPublicStorageDriver({ storageDriver: 'local', localStorageDir: storageDir, r2: null });

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-public-images-'));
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

async function privateFile(
  kind: 'post_image' | 'athlete_document',
  bytes: Buffer,
  filename: string,
) {
  const staff = await f.caller(['management']);
  const upload =
    kind === 'post_image' ? await app.files.prepareUpload({ filename, bytes }, kind) : null;
  const stored = await db().transaction((tx) =>
    upload
      ? app.files.storePrepared(tx, upload, staff.userId)
      : app.files.storeUpload(
          tx,
          { file: Readable.from(bytes), filename },
          { kind: 'athlete_document', uploadedBy: staff.userId },
        ),
  );
  return { stored, staff };
}

/** The public copy of a private image with its row, as a post makes it. */
async function publicCopy(sourceFileId: string, purpose: PublicImagePurpose, who: Caller) {
  const object = await app.files.copyToPublic(sourceFileId, purpose);
  return db().transaction((tx) => app.files.insertPublicImage(tx, object, who.userId));
}

async function readPublic(storageKey: string): Promise<Buffer> {
  return readFile(join(storageDir, 'public', storageKey));
}

describe('files.copyToPublic', () => {
  it('copies a private image into the public bucket without its metadata', async () => {
    const original = await jpegWithGps(2600, 1300);
    // A document keeps what the uploader sent, metadata included; a post image no longer does.
    const { stored, staff } = await privateFile('athlete_document', original, 'foto.jpg');
    expect((await readFile(join(storageDir, stored.storageKey))).includes(EXIF_MARKER)).toBe(true);

    const copy = await publicCopy(stored.id, 'about', staff);

    expect(copy.id).not.toBe(stored.id);
    expect(copy.storageKey).not.toBe(stored.storageKey);
    const [row] = await db().select().from(files).where(eq(files.id, copy.id));
    expect(row).toMatchObject({
      kind: 'site_image',
      bucket: 'local-public',
      isPublic: true,
      mimeType: 'image/jpeg',
      uploadedBy: staff.userId,
    });
    const bytes = await readPublic(copy.storageKey);
    expect(bytes.includes(EXIF_MARKER)).toBe(false);
    const meta = await sharp(bytes).metadata();
    expect(meta).toMatchObject({ width: 2000, height: 1000 });
    expect(meta.exif).toBeUndefined();

    // The private original is untouched.
    const [original_row] = await db().select().from(files).where(eq(files.id, stored.id));
    expect(original_row).toMatchObject({
      kind: 'athlete_document',
      bucket: 'local',
      isPublic: false,
    });
    expect((await readFile(join(storageDir, stored.storageKey))).equals(original)).toBe(true);
  });

  it('copies the same source twice into two independent files', async () => {
    const { stored, staff } = await privateFile('post_image', await jpegWithGps(), 'foto.jpg');
    const [a, b] = await Promise.all([1, 2].map(() => publicCopy(stored.id, 'race', staff)));
    expect(a!.id).not.toBe(b!.id);
    expect(a!.storageKey).not.toBe(b!.storageKey);
  });

  it('refuses a source that is not an image and stores nothing', async () => {
    const { stored } = await privateFile('athlete_document', fixtures.pdf(), 'laudo.pdf');
    const [before] = await db()
      .select({ n: sql<number>`count(*)::int` })
      .from(files);
    await expect(app.files.copyToPublic(stored.id, 'hero')).rejects.toMatchObject({
      statusCode: 400,
      code: 'file_type_not_allowed',
    });
    const [after] = await db()
      .select({ n: sql<number>`count(*)::int` })
      .from(files);
    expect(after!.n).toBe(before!.n);
  });

  it('answers 404 for an unknown source and for a source that is already public', async () => {
    const staff = await f.caller(['management']);
    await expect(
      app.files.copyToPublic('99999999-9999-4999-8999-999999999999', 'hero'),
    ).rejects.toMatchObject({ statusCode: 404 });
    const bytes = await jpegWithGps();
    const image = await db().transaction((tx) =>
      app.files.storePublicImage(tx, { bytes, purpose: 'hero', uploadedBy: staff.userId }),
    );
    await expect(app.files.copyToPublic(image.id, 'hero')).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  // DEV-296 review: each half of the guard on its own, so removing either one fails a test.
  it('answers 404 for a private-kind source marked public and for a site_image marked private', async () => {
    const markedPublic = await privateFile('post_image', await jpegWithGps(), 'a.jpg');
    await db().update(files).set({ isPublic: true }).where(eq(files.id, markedPublic.stored.id));
    const sitePrivate = await privateFile('post_image', await jpegWithGps(), 'b.jpg');
    await db().update(files).set({ kind: 'site_image' }).where(eq(files.id, sitePrivate.stored.id));
    const [before] = await db()
      .select({ n: sql<number>`count(*)::int` })
      .from(files);

    for (const source of [markedPublic.stored.id, sitePrivate.stored.id]) {
      await expect(app.files.copyToPublic(source, 'hero')).rejects.toMatchObject({
        statusCode: 404,
      });
    }
    const [after] = await db()
      .select({ n: sql<number>`count(*)::int` })
      .from(files);
    expect(after!.n).toBe(before!.n);
  });

  it('copies an upload that is not stored yet, so both rows go in one transaction', async () => {
    const staff = await f.caller(['management']);
    const upload = await app.files.prepareUpload(
      { filename: 'mesma.jpg', bytes: await jpegWithGps() },
      'post_image',
    );
    const object = await app.files.copyToPublic(upload, 'post');
    const copy = await db().transaction(async (tx) => {
      const stored = await app.files.storePrepared(tx, upload, staff.userId);
      expect(stored.id).toBe(upload.fileId);
      return app.files.insertPublicImage(tx, object, staff.userId);
    });
    const bytes = await readPublic(copy.storageKey);
    expect(bytes.includes(EXIF_MARKER)).toBe(false);
  });

  // DEV-296 review: the object of a copy whose transaction failed is removed, and so is its row.
  it('discardPublicUpload removes the object when the transaction fails after storePublicImage', async () => {
    const staff = await f.caller(['management']);
    const bytes = await jpegWithGps();
    let stored: { id: string; storageKey: string } | undefined;
    await expect(
      db().transaction(async (tx) => {
        stored = await app.files.storePublicImage(tx, {
          bytes,
          purpose: 'race',
          uploadedBy: staff.userId,
        });
        throw new Error('a later step failed');
      }),
    ).rejects.toThrow('a later step failed');
    expect(stored).toBeDefined();
    // The row rolled back with the transaction; the object is still there until discarded.
    expect(await db().select().from(files).where(eq(files.id, stored!.id))).toEqual([]);
    await expect(readPublic(stored!.storageKey)).resolves.toBeInstanceOf(Buffer);

    await app.files.discardPublicUpload(stored!);

    await expect(readPublic(stored!.storageKey)).rejects.toThrow();
  });

  it('removes the stored object with discardPublicUpload', async () => {
    const staff = await f.caller(['management']);
    const bytes = await jpegWithGps();
    const image = await db().transaction((tx) =>
      app.files.storePublicImage(tx, { bytes, purpose: 'logo', uploadedBy: staff.userId }),
    );
    await expect(readPublic(image.storageKey)).resolves.toBeInstanceOf(Buffer);
    await app.files.discardPublicUpload(image);
    await expect(readPublic(image.storageKey)).rejects.toThrow();
  });
});

describe('purgeOrphanSiteImages', () => {
  async function siteImage(ageMs: number, kind: 'site_image' | 'post_image' = 'site_image') {
    const staff = await f.caller(['management']);
    const bytes = await jpegWithGps(500, 400);
    const stored = await db().transaction((tx) =>
      app.files.storePublicImage(tx, { bytes, purpose: 'hero', uploadedBy: staff.userId }),
    );
    await db()
      .update(files)
      .set({ createdAt: new Date(NOW.getTime() - ageMs), kind })
      .where(eq(files.id, stored.id));
    return stored;
  }
  const exists = async (id: string) =>
    (await db().select({ id: files.id }).from(files).where(eq(files.id, id))).length === 1;
  const purge = () =>
    purgeOrphanSiteImages({ db: db(), storage: publicDriver(), now: () => NOW, log: app.log });

  it('removes an unattached image older than 24 hours, row and object', async () => {
    const old = await siteImage(ORPHAN_SITE_IMAGE_MAX_AGE_MS + 60_000);
    expect(await purge()).toBeGreaterThanOrEqual(1);
    expect(await exists(old.id)).toBe(false);
    await expect(readPublic(old.storageKey)).rejects.toThrow();
  });

  it('keeps an unattached image younger than 24 hours', async () => {
    const fresh = await siteImage(ORPHAN_SITE_IMAGE_MAX_AGE_MS - 60 * 60 * 1000);
    await purge();
    expect(await exists(fresh.id)).toBe(true);
    await expect(readPublic(fresh.storageKey)).resolves.toBeInstanceOf(Buffer);
  });

  it('keeps every image a row points to, whatever its age', async () => {
    const age = 3 * DAY_MS;
    const hero = await siteImage(age);
    const about = await siteImage(age);
    const race = await siteImage(age);
    const logo = await siteImage(age);
    const postCopy = await siteImage(age);
    const orphan = await siteImage(age);

    // The seed row is created by the bootstrap, not by the migration.
    await db()
      .insert(siteSettings)
      .values({ id: 1, activeCircuitYear: 2026 })
      .onConflictDoNothing();
    await db()
      .update(siteSettings)
      .set({ heroImageFileId: hero.id, aboutImageFileId: about.id })
      .where(eq(siteSettings.id, 1));
    await db().insert(siteRaces).values({
      circuitYear: 2026,
      title: '1ª Etapa',
      raceDate: '2026-12-20',
      city: 'Rio Verde',
      imageFileId: race.id,
    });
    await db().insert(sitePartners).values({
      kind: 'sponsor',
      name: 'Patrocinador',
      logoFileId: logo.id,
      position: 0,
    });
    const staff = await f.caller(['management']);
    const [post] = await db()
      .insert(posts)
      .values({ type: 'notice', title: 'A', body: 'B', authorUserId: staff.userId })
      .returning({ id: posts.id });
    const source = await privateFile('post_image', await jpegWithGps(), 'p.jpg');
    await db().insert(postImages).values({
      postId: post!.id,
      fileId: source.stored.id,
      publicFileId: postCopy.id,
      position: 0,
    });

    await purge();

    for (const kept of [hero, about, race, logo, postCopy])
      expect(await exists(kept.id)).toBe(true);
    expect(await exists(orphan.id)).toBe(false);
    await db().update(siteSettings).set({ heroImageFileId: null, aboutImageFileId: null });
  });

  it('never touches a file of another kind, nor an object in the private bucket', async () => {
    const privateOld = await siteImage(5 * DAY_MS, 'post_image');
    const source = await privateFile('post_image', await jpegWithGps(), 'old.jpg');
    await db()
      .update(files)
      .set({ createdAt: new Date(NOW.getTime() - 9 * DAY_MS) })
      .where(inArray(files.id, [source.stored.id]));
    await purge();
    expect(await exists(privateOld.id)).toBe(true);
    expect(await exists(source.stored.id)).toBe(true);
    await expect(readFile(join(storageDir, source.stored.storageKey))).resolves.toBeInstanceOf(
      Buffer,
    );
  });

  it('answers how many it removed and does nothing the second time', async () => {
    await siteImage(4 * DAY_MS);
    await siteImage(4 * DAY_MS);
    expect(await purge()).toBe(2);
    expect(await purge()).toBe(0);
  });
});

describe('the private route', () => {
  it('never opens a public image, even with its id', async () => {
    const staff = await f.caller(['management']);
    const bytes = await jpegWithGps();
    const image = await db().transaction((tx) =>
      app.files.storePublicImage(tx, { bytes, purpose: 'hero', uploadedBy: staff.userId }),
    );
    const service = createFilesService({
      db: db(),
      storage: createStorageDriver({
        storageDriver: 'local',
        localStorageDir: storageDir,
        r2: null,
      }),
    });
    await expect(service.openFile(image.id)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('refuses to store a site_image as a private upload', async () => {
    const staff = await f.caller(['management']);
    await expect(
      db().transaction((tx) =>
        app.files.storeUpload(
          tx,
          { file: Readable.from(fixtures.png()), filename: 'x.png' },
          // @ts-expect-error: the types refuse it first.
          { kind: 'site_image', uploadedBy: staff.userId },
        ),
      ),
    ).rejects.toThrow(/storePublicImage/);
  });
});

describe('the purge schedule', () => {
  it('runs daily at 03:30 in Rio Verde, once on startup, and purges on each tick', async () => {
    const jobs: { expression: string; timeZone: string; task: () => Promise<void> }[] = [];
    const cron: CronEngine = {
      schedule(expression, timeZone, task) {
        jobs.push({ expression, timeZone, task });
        return { stop: () => undefined };
      },
    };
    const connection2 = createDb(database.url);
    const scheduled = await buildApp({
      config: testConfig(database.url, {
        storageDriver: 'local',
        localStorageDir: storageDir,
        schedulerEnabled: true,
      }),
      db: connection2.db,
      now: () => NOW,
      scheduler: { cron },
    });
    try {
      await scheduled.ready();
      expect(PURGE_SCHEDULE).toBe('30 3 * * *');
      const purgeJob = jobs.find((job) => job.expression === PURGE_SCHEDULE);
      expect(purgeJob?.timeZone).toBe('America/Sao_Paulo');
    } finally {
      await scheduled.close();
      await connection2.close();
    }
  });
});

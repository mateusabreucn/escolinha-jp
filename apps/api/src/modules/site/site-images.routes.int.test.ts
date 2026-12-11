import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { fixtures, multipartForm, type FormPart } from '../../../test/helpers/files.js';
import {
  animatedWebp,
  EXIF_MARKER,
  jpegWithGps,
  pngImage,
  SVG_BYTES,
  webpImage,
} from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { auditLogs, files } from '../../db/schema/index.js';

// POST /site/images (M9-2, M9-D8, M9-D13): management and admin upload one image; the API
// re-encodes it without metadata and stores it in the public bucket. Every refusal leaves the
// database and both buckets exactly as they were.

const COOKIE = 'jp_session';
const MB = 1024 * 1024;

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'site-images');
const { caller, athleteCaller, guardianOf } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-site-images-'));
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

function upload(who: Caller | null, parts: FormPart[]) {
  const form = multipartForm(parts);
  return app.inject({
    method: 'POST',
    url: '/api/site/images',
    headers: { ...form.headers, origin: TEST_APP_URL },
    ...(who ? { cookies: { [COOKIE]: who.cookie } } : {}),
    payload: form.payload,
  });
}

const imagePart = (
  content: Buffer,
  filename = 'foto.jpg',
  contentType = 'image/jpeg',
): FormPart => ({
  name: 'file',
  filename,
  content,
  contentType,
});
const purposePart = (value: string): FormPart => ({ name: 'purpose', value });

async function countObjects(directory: string): Promise<number> {
  let total = 0;
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isDirectory()) total += await countObjects(join(directory, entry.name));
    else total += 1;
  }
  return total;
}

interface Snapshot {
  fileRows: number;
  auditRows: number;
  privateObjects: number;
  publicObjects: number;
}

async function snapshot(): Promise<Snapshot> {
  const [fileRows] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(files);
  const [auditRows] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(auditLogs);
  return {
    fileRows: fileRows!.n,
    auditRows: auditRows!.n,
    privateObjects: await countObjects(join(storageDir, 'files')),
    publicObjects: await countObjects(join(storageDir, 'public')),
  };
}

async function expectRefusedAndUnchanged(
  response: Awaited<ReturnType<typeof upload>>,
  status: number,
  code: string | null,
  before: Snapshot,
) {
  expect(response.statusCode).toBe(status);
  if (code !== null) expect(errorOf(response).code).toBe(code);
  expect(await snapshot()).toEqual(before);
}

describe('POST /site/images — who may upload (M9-D13)', () => {
  it('rejects a request without a session with 401', async () => {
    const before = await snapshot();
    const res = await upload(null, [imagePart(await jpegWithGps()), purposePart('hero')]);
    await expectRefusedAndUnchanged(res, 401, null, before);
  });

  it.each([
    ['coach', () => caller(['coach'])],
    ['athlete', async () => athleteCaller()],
    [
      'guardian',
      async () => {
        const athlete = await athleteCaller();
        return guardianOf(athlete.athleteId);
      },
    ],
    ['a user with no role', () => caller([])],
  ])('answers 403 to a %s and changes nothing', async (_name, make) => {
    const who = await make();
    const before = await snapshot();
    const res = await upload(who, [imagePart(await jpegWithGps()), purposePart('hero')]);
    await expectRefusedAndUnchanged(res, 403, null, before);
  });

  it.each(['management', 'admin'] as const)('lets %s upload', async (role) => {
    const who = await caller([role]);
    const res = await upload(who, [imagePart(await jpegWithGps()), purposePart('hero')]);
    expect(res.statusCode).toBe(201);
  });
});

describe('POST /site/images — the pipeline (M9-D8)', () => {
  it('stores a JPEG with GPS EXIF in the public bucket with no metadata at all', async () => {
    const staff = await caller(['management']);
    const original = await jpegWithGps(3000, 2000);
    expect(original.includes(EXIF_MARKER)).toBe(true);
    const before = await snapshot();

    const res = await upload(staff, [
      imagePart(original, 'IMG_2026_casa-da-maria.jpg'),
      purposePart('hero'),
    ]);

    expect(res.statusCode).toBe(201);
    const body = res.json<{ fileId: string; url: string }>();
    expect(Object.keys(body).sort()).toEqual(['fileId', 'url']);
    expect(body.url).toBe(`/api/public/media/${body.fileId}`);

    const [row] = await db().select().from(files).where(eq(files.id, body.fileId));
    expect(row).toMatchObject({
      kind: 'site_image',
      bucket: 'local-public',
      isPublic: true,
      mimeType: 'image/jpeg',
      uploadedBy: staff.userId,
    });
    expect(row!.storageKey).toMatch(/^files\/[0-9a-f-]{36}$/);
    expect(row!.storageKey).not.toContain(body.fileId);
    // The client's file name can hold a person or a place; it is not kept.
    expect(row!.originalName).not.toMatch(/maria|IMG_2026/i);

    // Read the stored bytes back: no EXIF, GPS, camera data or thumbnail, and cut to 2000 px.
    const stored = await readFile(join(storageDir, 'public', row!.storageKey));
    expect(stored.length).toBe(row!.sizeBytes);
    expect(createHash('sha256').update(stored).digest('hex')).toBe(row!.sha256);
    expect(stored.equals(original)).toBe(false);
    expect(stored.includes(EXIF_MARKER)).toBe(false);
    expect(stored.includes('Casa da familia')).toBe(false);
    const meta = await sharp(stored).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 2000, height: 1333 });
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.iptc).toBeUndefined();

    // Nothing of the original upload reached the private bucket, and nothing was audited.
    const after = await snapshot();
    expect(after.privateObjects).toBe(before.privateObjects);
    expect(after.publicObjects).toBe(before.publicObjects + 1);
    expect(after.fileRows).toBe(before.fileRows + 1);
    expect(after.auditRows).toBe(before.auditRows);
  });

  it('detects the type from the bytes: a PNG declared as JPEG is stored as a PNG', async () => {
    const staff = await caller(['management']);
    const res = await upload(staff, [
      imagePart(await pngImage(), 'errado.jpg', 'image/jpeg'),
      purposePart('about'),
    ]);
    expect(res.statusCode).toBe(201);
    const [row] = await db()
      .select()
      .from(files)
      .where(eq(files.id, res.json<{ fileId: string }>().fileId));
    expect(row!.mimeType).toBe('image/png');
    const stored = await readFile(join(storageDir, 'public', row!.storageKey));
    expect((await sharp(stored).metadata()).format).toBe('png');
  });

  it('accepts a WEBP and gives every upload its own random key', async () => {
    const staff = await caller(['management']);
    const webp = await webpImage();
    const first = await upload(staff, [
      imagePart(webp, 'a.webp', 'image/webp'),
      purposePart('race'),
    ]);
    const second = await upload(staff, [
      imagePart(webp, 'a.webp', 'image/webp'),
      purposePart('race'),
    ]);
    expect([first.statusCode, second.statusCode]).toEqual([201, 201]);
    const ids = [first, second].map((r) => r.json<{ fileId: string }>().fileId);
    expect(ids[0]).not.toBe(ids[1]);
    const rows = await Promise.all(
      ids.map((id) => db().select().from(files).where(eq(files.id, id))),
    );
    expect(rows[0]![0]!.storageKey).not.toBe(rows[1]![0]!.storageKey);
    expect(rows[0]![0]!.mimeType).toBe('image/webp');
  });

  it('cuts a logo to 800 px and the other purposes to 2000 px', async () => {
    const staff = await caller(['management']);
    const wide = await pngImage(2400, 1200);
    const sizes: Record<string, number> = {};
    for (const purpose of ['logo', 'hero', 'about', 'race']) {
      const res = await upload(staff, [
        imagePart(wide, 'x.png', 'image/png'),
        purposePart(purpose),
      ]);
      expect(res.statusCode).toBe(201);
      const [row] = await db()
        .select()
        .from(files)
        .where(eq(files.id, res.json<{ fileId: string }>().fileId));
      const meta = await sharp(
        await readFile(join(storageDir, 'public', row!.storageKey)),
      ).metadata();
      sizes[purpose] = meta.width!;
    }
    expect(sizes).toEqual({ logo: 800, hero: 2000, about: 2000, race: 2000 });
  });
});

describe('POST /site/images — refusals leave everything unchanged', () => {
  it.each([
    ['an SVG', () => Promise.resolve(SVG_BYTES), 'logo.svg', 'image/svg+xml'],
    ['an SVG declared as PNG', () => Promise.resolve(SVG_BYTES), 'logo.png', 'image/png'],
    ['an HTML page named .jpg', () => Promise.resolve(fixtures.html()), 'foto.jpg', 'image/jpeg'],
    ['a PDF named .png', () => Promise.resolve(fixtures.pdf()), 'foto.png', 'image/png'],
    [
      'a GIF',
      () =>
        sharp({ create: { width: 300, height: 300, channels: 3, background: 'red' } })
          .gif()
          .toBuffer(),
      'a.gif',
      'image/gif',
    ],
    ['an animated WEBP', () => animatedWebp(), 'a.webp', 'image/webp'],
    [
      'a corrupt JPEG',
      async () => Buffer.concat([(await jpegWithGps()).subarray(0, 300), Buffer.alloc(3000, 0x41)]),
      'a.jpg',
      'image/jpeg',
    ],
  ])('answers 400 file_type_not_allowed to %s', async (_name, make, filename, contentType) => {
    const staff = await caller(['management']);
    const before = await snapshot();
    const res = await upload(staff, [
      imagePart(await make(), filename, contentType),
      purposePart('hero'),
    ]);
    await expectRefusedAndUnchanged(res, 400, 'file_type_not_allowed', before);
  });

  it('answers 400 image_too_small to a 1x1 PNG renamed .jpg', async () => {
    const staff = await caller(['management']);
    const before = await snapshot();
    const res = await upload(staff, [
      imagePart(fixtures.png(), 'pixel.jpg', 'image/jpeg'),
      purposePart('hero'),
    ]);
    await expectRefusedAndUnchanged(res, 400, 'image_too_small', before);
  });

  it('answers 413 file_too_large to a 6 MB file', async () => {
    const staff = await caller(['management']);
    const before = await snapshot();
    const res = await upload(staff, [
      imagePart(Buffer.concat([await jpegWithGps(), Buffer.alloc(6 * MB)]), 'grande.jpg'),
      purposePart('hero'),
    ]);
    await expectRefusedAndUnchanged(res, 413, 'file_too_large', before);
  });

  it.each([
    ['an unknown purpose', ['file', 'purpose:avatar']],
    ['no purpose', ['file']],
    ['no file', ['purpose:hero']],
    ['an extra part', ['file', 'purpose:hero', 'caption:oi']],
    ['a repeated purpose', ['file', 'purpose:hero', 'purpose:logo']],
  ])('answers 400 to %s', async (_name, layout) => {
    const staff = await caller(['management']);
    const image = await jpegWithGps();
    const parts = layout.map((entry): FormPart => {
      if (entry === 'file') return imagePart(image);
      const [name, value] = entry.split(':') as [string, string];
      return { name, value };
    });
    const before = await snapshot();
    const res = await upload(staff, parts);
    await expectRefusedAndUnchanged(res, 400, null, before);
  });

  it('answers 400 to a body that is not multipart', async () => {
    const staff = await caller(['management']);
    const before = await snapshot();
    const res = await app.inject({
      method: 'POST',
      url: '/api/site/images',
      headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
      cookies: { [COOKIE]: staff.cookie },
      payload: JSON.stringify({ purpose: 'hero' }),
    });
    await expectRefusedAndUnchanged(res, 400, null, before);
  });
});

describe('POST /site/images — upload slots', () => {
  it('shares the upload slot limiter: the 4th concurrent upload gets 429 and the rest succeed', async () => {
    const staff = await caller(['management']);
    const image = await jpegWithGps(900, 600);
    const gate = postgres(database.url, { max: 2 });
    const holder = await gate.reserve();
    let firstThree: Array<ReturnType<typeof upload>>;

    try {
      // Inserts into `files` wait on this lock, so three uploads hold their slots.
      await holder`begin`;
      await holder`lock table files in share row exclusive mode`;
      firstThree = [1, 2, 3].map(() => upload(staff, [imagePart(image), purposePart('hero')]));
      await vi.waitFor(
        async () => {
          const [row] = await gate<{ n: number }[]>`
            select count(*)::int as n from pg_stat_activity
            where datname = current_database() and wait_event_type = 'Lock'
          `;
          expect(row?.n).toBe(3);
        },
        { timeout: 10_000, interval: 20 },
      );
      const fourth = await upload(staff, [imagePart(image), purposePart('hero')]);
      expect(fourth.statusCode).toBe(429);
      expect(errorOf(fourth).code).toBe('rate_limited');
    } finally {
      await holder`rollback`.catch(() => undefined);
      holder.release();
      await gate.end();
    }

    expect((await Promise.all(firstThree)).map((r) => r.statusCode)).toEqual([201, 201, 201]);
  });

  it('leaves no row and no object behind when the database write fails', async () => {
    const staff = await caller(['management']);
    await db().execute(
      sql.raw(`
        create or replace function fail_site_image_row_test() returns trigger as $$
        begin
          if new.kind = 'site_image' and new.uploaded_by = '${staff.userId}'::uuid then
            raise exception 'simulated files insert failure';
          end if;
          return new;
        end;
        $$ language plpgsql;
      `),
    );
    await db().execute(
      sql.raw(`
        create trigger fail_site_image_row_test_trg
        before insert on files
        for each row execute function fail_site_image_row_test();
      `),
    );
    const before = await snapshot();
    try {
      const res = await upload(staff, [imagePart(await jpegWithGps()), purposePart('hero')]);
      expect(res.statusCode).toBe(500);
      expect(await snapshot()).toEqual(before);
    } finally {
      await db().execute(sql`drop trigger if exists fail_site_image_row_test_trg on files`);
      await db().execute(sql`drop function if exists fail_site_image_row_test()`);
    }
  });
});

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { StoredRole } from '@escolinha/shared';
import { and, asc, count, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nextCpf } from '../../../test/helpers/enrollment-forms.js';
import { fixtures, multipartForm, type FormPart } from '../../../test/helpers/files.js';
import { samePicture } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  auditLogs,
  files,
  people,
  users,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';

/**
 * The photo of the signed-in person (DEV-356): `/me/photo` takes no id, so each caller only ever
 * reaches their own. For an athlete it is the photo of the athlete profile.
 */

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const URL = '/api/me/photo';
const MB = 1024 * 1024;

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;

const db = () => connection.db;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-own-photo-'));
  app = await buildApp({
    config: testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir }),
    db: connection.db,
    email: { worker: false },
  });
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

async function caller(roles: StoredRole[] = []): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `foto-${counter++}@example.org`,
    password: PASSWORD,
    roles,
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, personId: user.personId, cookie: session.token };
}

let registration = 8000;

/** The caller's person becomes an athlete; answers the athlete id. */
async function asAthlete(who: Caller): Promise<string> {
  await db()
    .update(people)
    .set({ cpf: nextCpf(), birthDate: '1998-03-10', sex: 'female' })
    .where(eq(people.id, who.personId));
  const [athlete] = await db()
    .insert(athletes)
    .values({
      personId: who.personId,
      registrationNumber: registration++,
      imageConsent: true,
      status: 'active',
      enrolledAt: '2026-02-01',
    })
    .returning({ id: athletes.id });
  return athlete!.id;
}

async function guardianOf(athleteId: string): Promise<Caller> {
  const guardian = await caller();
  await db().insert(athleteGuardians).values({
    athleteId,
    guardianPersonId: guardian.personId,
    relationship: 'mother',
    isPrimary: true,
  });
  return guardian;
}

const cookieOf = (who: Caller | null) => (who ? { cookie: `${COOKIE}=${who.cookie}` } : {});

function call(
  method: 'GET' | 'DELETE',
  url: string,
  who: Caller | null,
  origin: string | null = TEST_APP_URL,
) {
  return app.inject({
    method,
    url,
    remoteAddress: '10.130.0.1',
    headers: { ...(method === 'GET' || origin === null ? {} : { origin }), ...cookieOf(who) },
  });
}

const photoPart = (content: Buffer, filename = 'foto.png'): FormPart => ({
  name: 'photo',
  filename,
  content,
  contentType: 'image/png',
});

function send(
  who: Caller | null,
  parts: FormPart[] = [photoPart(fixtures.png())],
  url = URL,
  origin: string | null = TEST_APP_URL,
) {
  const { payload, headers } = multipartForm(parts);
  return app.inject({
    method: 'PUT',
    url,
    remoteAddress: '10.130.0.1',
    headers: { ...headers, ...(origin === null ? {} : { origin }), ...cookieOf(who) },
    payload,
  });
}

const read = (who: Caller | null, url = URL) => call('GET', url, who);
const remove = (who: Caller | null) => call('DELETE', URL, who);
const hasPhoto = async (who: Caller) =>
  (await call('GET', '/api/auth/me', who)).json<{ hasPhoto: unknown }>().hasPhoto;

async function photoFileIdOf(who: Pick<Caller, 'personId'>): Promise<string | null> {
  const [row] = await db()
    .select({ photoFileId: people.photoFileId })
    .from(people)
    .where(eq(people.id, who.personId));
  return row?.photoFileId ?? null;
}

/** The object in storage behind the person's photo. */
async function storedPhotoOf(who: Pick<Caller, 'personId'>): Promise<Buffer> {
  const [file] = await db()
    .select()
    .from(files)
    .where(eq(files.id, (await photoFileIdOf(who))!));
  return readFile(join(storageDir, file!.storageKey));
}

/** The answer is the person's stored photo, byte for byte, and the picture is the one sent. */
async function expectPhoto(
  response: { rawPayload: Buffer },
  who: Pick<Caller, 'personId'>,
  sent: Buffer,
) {
  expect(response.rawPayload.equals(await storedPhotoOf(who))).toBe(true);
  expect(await samePicture(response.rawPayload, sent)).toBe(true);
}

/** What a refused request must leave identical: the person, and how many files and audit rows. */
async function stateOf(who: Caller) {
  const [person] = await db().select().from(people).where(eq(people.id, who.personId));
  const [fileCount] = await db().select({ total: count() }).from(files);
  const [audits] = await db().select({ total: count() }).from(auditLogs);
  return { person, files: fileCount?.total, audits: audits?.total };
}

const auditsOf = (who: Caller, action: string) =>
  db()
    .select()
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.entity, 'person'),
        eq(auditLogs.entityId, who.personId),
        eq(auditLogs.action, action),
      ),
    )
    .orderBy(asc(auditLogs.id));

const codeOf = (response: { json<T>(): T }) =>
  response.json<{ error: { code: string } }>().error.code;

const NO_PHOTO = { error: { code: 'photo_not_found', message: 'Você ainda não tem foto.' } };

describe('who may use /me/photo', () => {
  const ROUTES = [
    { route: 'GET', request: read },
    { route: 'PUT', request: (who: Caller | null) => send(who) },
    { route: 'DELETE', request: remove },
  ];

  it.each(ROUTES)('$route answers 401 without a session and changes nothing', async (row) => {
    const who = await caller();
    const before = await stateOf(who);

    const response = await row.request(null);

    expect(response.statusCode).toBe(401);
    expect(codeOf(response)).toBe('unauthorized');
    expect(await stateOf(who)).toEqual(before);
  });

  it.each(ROUTES)(
    '$route answers 403 password_expired with an expired password and changes nothing',
    async (row) => {
      const who = await caller(['management']);
      expect((await send(who)).statusCode).toBe(204);
      await db()
        .update(users)
        .set({ passwordExpiresAt: new Date('2020-01-01T00:00:00.000Z') })
        .where(eq(users.id, who.userId));
      const before = await stateOf(who);

      const response = await row.request(who);

      expect(response.statusCode).toBe(403);
      expect(codeOf(response)).toBe('password_expired');
      expect(await stateOf(who)).toEqual(before);
    },
  );

  it('refuses a write from another origin and changes nothing', async () => {
    const who = await caller();
    await send(who);
    const before = await stateOf(who);

    for (const origin of [null, 'https://outro.example.org']) {
      expect((await send(who, undefined, URL, origin)).statusCode).toBe(403);
      expect((await call('DELETE', URL, who, origin)).statusCode).toBe(403);
    }

    expect(await stateOf(who)).toEqual(before);
  });

  it.each([
    ['an admin', ['admin']],
    ['management', ['management']],
    ['a coach', ['coach']],
    ['a user with no role', []],
  ] as [string, StoredRole[]][])(
    'lets %s send, read and remove their photo',
    async (_who, roles) => {
      const who = await caller(roles);

      expect((await send(who)).statusCode).toBe(204);
      const sent = await read(who);
      expect(sent.statusCode).toBe(200);
      await expectPhoto(sent, who, fixtures.png());
      expect((await remove(who)).statusCode).toBe(204);
      expect((await read(who)).statusCode).toBe(404);
    },
  );

  it("reaches only the caller's photo, whatever id the request carries", async () => {
    const other = await caller(['management']);
    await send(other, [photoPart(fixtures.jpeg(), 'outra.jpg')]);
    const before = await photoFileIdOf(other);
    const who = await caller(['admin']);
    const ids = `?personId=${other.personId}&userId=${other.userId}&id=${other.personId}`;

    expect((await read(who, `${URL}${ids}`)).json()).toEqual(NO_PHOTO);
    expect((await send(who, undefined, `${URL}${ids}`)).statusCode).toBe(204);
    expect((await call('DELETE', `${URL}${ids}`, who)).statusCode).toBe(204);

    expect(await photoFileIdOf(other)).toBe(before);
    await expectPhoto(await read(other), other, fixtures.jpeg());
  });
});

describe('GET /me/photo', () => {
  it('streams the photo with the safe headers of the athlete photo', async () => {
    const who = await caller();
    await send(who);

    const response = await read(who);

    expect(response.headers['content-type']).toBe('image/png');
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-disposition']).toMatch(/^inline/);
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
  });

  it('answers 404 photo_not_found, never cached, when there is none', async () => {
    const response = await read(await caller());
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual(NO_PHOTO);
    expect(response.headers['cache-control']).toBe('no-store');
  });
});

describe('PUT /me/photo', () => {
  it('stores a checked, private photo uploaded by the caller', async () => {
    const who = await caller(['coach']);

    await send(who, [photoPart(fixtures.jpeg(), 'eu.png')]);

    const [file] = await db()
      .select()
      .from(files)
      .where(eq(files.id, (await photoFileIdOf(who))!));
    expect(file).toMatchObject({
      kind: 'athlete_photo',
      mimeType: 'image/jpeg',
      uploadedBy: who.userId,
      isPublic: false,
    });
  });

  it.each([
    ['a PDF', fixtures.pdf(), 'file_type_not_allowed'],
    ['an HTML page disguised as .png', fixtures.html(), 'file_type_not_allowed'],
    ['bytes of no known type', fixtures.random(2048), 'file_type_not_allowed'],
    [
      'a PNG of 5 MB + 1 byte',
      Buffer.concat([fixtures.png(), fixtures.random(5 * MB)]),
      'file_too_large',
    ],
  ])('refuses %s with 400 and keeps the current photo', async (_case, content, code) => {
    const who = await caller();
    await send(who);
    const before = await stateOf(who);

    const response = await send(who, [photoPart(content)]);

    expect(response.statusCode).toBe(400);
    expect(codeOf(response)).toBe(code);
    expect(await stateOf(who)).toEqual(before);
  });

  it('refuses a body with no photo, another part, two photos or no multipart at all', async () => {
    const who = await caller();
    const before = await stateOf(who);

    const answers = [
      await send(who, [{ name: 'note', value: 'oi' }]),
      await send(who, [{ name: 'file', filename: 'foto.png', content: fixtures.png() }]),
      await send(who, [photoPart(fixtures.png()), photoPart(fixtures.png(), 'outra.png')]),
      await app.inject({
        method: 'PUT',
        url: URL,
        headers: { origin: TEST_APP_URL, ...cookieOf(who) },
        payload: { photo: 'x' },
      }),
    ];

    for (const response of answers) {
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        error: { code: 'invalid_photo', message: 'Envie uma foto em JPEG, PNG ou WEBP.' },
      });
    }
    expect(await stateOf(who)).toEqual(before);
  });

  it('replaces the photo, keeps the previous file, and audits the file ids only', async () => {
    const who = await caller(['management']);

    await send(who);
    const first = (await photoFileIdOf(who))!;
    await send(who, [photoPart(fixtures.jpeg(), 'nova.jpg')]);
    const second = (await photoFileIdOf(who))!;

    expect(second).not.toBe(first);
    await expectPhoto(await read(who), who, fixtures.jpeg());
    expect(await db().select().from(files).where(eq(files.id, first))).toHaveLength(1);
    const entries = await auditsOf(who, 'person.photo_update');
    expect(entries.map((entry) => entry.changes)).toEqual([
      { photoFileId: { before: null, after: first } },
      { photoFileId: { before: first, after: second } },
    ]);
    expect(entries.map((entry) => entry.actorUserId)).toEqual([who.userId, who.userId]);
  });
});

describe('DELETE /me/photo', () => {
  it('unlinks the photo, keeps the file, and audits the file id only', async () => {
    const who = await caller();
    await send(who);
    const fileId = (await photoFileIdOf(who))!;

    expect((await remove(who)).statusCode).toBe(204);

    expect(await photoFileIdOf(who)).toBeNull();
    expect((await read(who)).json()).toEqual(NO_PHOTO);
    expect(await db().select().from(files).where(eq(files.id, fileId))).toHaveLength(1);
    const entries = await auditsOf(who, 'person.photo_remove');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actorUserId: who.userId,
      changes: { photoFileId: { before: fileId, after: null } },
    });
  });

  it('answers 204 with no photo to remove, and audits nothing', async () => {
    const who = await caller();
    const before = await stateOf(who);
    expect((await remove(who)).statusCode).toBe(204);
    expect(await stateOf(who)).toEqual(before);
  });
});

describe('GET /auth/me', () => {
  it('says whether the person has a photo, and never which file it is', async () => {
    const who = await caller(['coach']);
    expect(await hasPhoto(who)).toBe(false);
    await send(who);
    expect(await hasPhoto(who)).toBe(true);
    const body = (await call('GET', '/api/auth/me', who)).body;
    expect(body).not.toContain((await photoFileIdOf(who))!);
    await remove(who);
    expect(await hasPhoto(who)).toBe(false);
  });
});

describe('an athlete with a login has one photo', () => {
  const athletePhoto = (athleteId: string) => `/api/athletes/${athleteId}/photo`;

  it('shows in the athlete profile what the account sent, and its removal', async () => {
    const who = await caller();
    const athleteId = await asAthlete(who);
    const guardian = await guardianOf(athleteId);
    const management = await caller(['management']);

    await send(who, [photoPart(fixtures.jpeg())]);
    for (const reader of [who, guardian, management]) {
      const shown = await read(reader, athletePhoto(athleteId));
      expect(shown.statusCode).toBe(200);
      await expectPhoto(shown, who, fixtures.jpeg());
    }

    await remove(who);
    expect((await read(guardian, athletePhoto(athleteId))).statusCode).toBe(404);
  });

  it('shows in the account what the athlete profile received', async () => {
    const who = await caller();
    const athleteId = await asAthlete(who);
    const management = await caller(['management']);

    expect(
      (await send(management, [photoPart(fixtures.jpeg())], athletePhoto(athleteId))).statusCode,
    ).toBe(204);

    await expectPhoto(await read(who), who, fixtures.jpeg());
    expect(await hasPhoto(who)).toBe(true);
    // The one who sent it changed the athlete's photo, never their own.
    expect(await hasPhoto(management)).toBe(false);
  });

  it('keeps the athlete routes closed to who they were closed to', async () => {
    const who = await caller();
    const athleteId = await asAthlete(who);
    await send(who);
    const otherGuardian = await guardianOf(await asAthlete(await caller()));
    // Having a photo of their own opens nothing.
    for (const outsider of [otherGuardian, await caller(['coach']), await caller()]) {
      await send(outsider);
      const before = await stateOf(who);
      expect((await read(outsider, athletePhoto(athleteId))).statusCode).toBe(404);
      expect((await send(outsider, undefined, athletePhoto(athleteId))).statusCode).toBe(404);
      expect(await stateOf(who)).toEqual(before);
    }
    expect((await read(null, athletePhoto(athleteId))).statusCode).toBe(401);
    expect((await send(null, undefined, athletePhoto(athleteId))).statusCode).toBe(401);
    // Removing stays with the person: the athlete routes gained no DELETE.
    const management = await caller(['management']);
    expect((await call('DELETE', athletePhoto(athleteId), management)).statusCode).toBe(404);
    expect(await photoFileIdOf(who)).not.toBeNull();
  });
});

/** The cap on photos read at the same time, athlete profile and account together. */
const PHOTO_CAPACITY = 3;

/**
 * An upload whose body stops in the middle of the file until `finish`. `reading` resolves when the
 * API starts reading the body, and rejects if it answers before that.
 */
function stalled(who: Caller | null, url = URL) {
  const { payload, headers } = multipartForm([
    photoPart(Buffer.concat([fixtures.png(), Buffer.alloc(2000, 0)])),
  ]);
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
    method: 'PUT',
    url,
    remoteAddress: '10.130.0.1',
    headers: { ...headers, origin: TEST_APP_URL, ...cookieOf(who) },
    payload: stream,
  });
  const answeredEarly = response.then((early) => {
    throw new Error(`answered ${early.statusCode} before reading the body`);
  });
  return {
    reading: Promise.race([started, answeredEarly]),
    finish() {
      stream.push(payload.subarray(splitAt));
      stream.push(null);
      return response;
    },
  };
}

describe('uploads at the same time', () => {
  it('shares the photo slots with the athlete profile, and frees them', async () => {
    const who = await caller();
    const athleteId = await asAthlete(who);
    const athletePhoto = `/api/athletes/${athleteId}/photo`;
    const reading = [stalled(who), stalled(who), stalled(who, athletePhoto)];
    expect(reading).toHaveLength(PHOTO_CAPACITY);
    await Promise.all(reading.map((upload) => upload.reading));
    const before = await stateOf(who);

    for (const url of [URL, athletePhoto]) {
      const extra = await send(who, undefined, url);
      expect(extra.statusCode).toBe(429);
      expect(codeOf(extra)).toBe('rate_limited');
    }
    // The session comes first: a stranger never learns that the slots are taken.
    expect((await send(null)).statusCode).toBe(401);
    expect(await stateOf(who)).toEqual(before);

    const finished = await Promise.all(reading.map((upload) => upload.finish()));
    expect(finished.map((response) => response.statusCode)).toEqual([204, 204, 204]);
    // Refusals give their slot back too: more of them than there are slots.
    for (let i = 0; i <= PHOTO_CAPACITY; i++) {
      expect((await send(who, [photoPart(fixtures.pdf())])).statusCode).toBe(400);
    }
    expect((await send(who)).statusCode).toBe(204);
  });

  it('answers 401 without reading the body', async () => {
    const upload = stalled(null);
    await upload.reading.catch(() => undefined);
    expect((await upload.finish()).statusCode).toBe(401);
  });
});

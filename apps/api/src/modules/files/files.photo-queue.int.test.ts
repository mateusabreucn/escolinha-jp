import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { request as httpRequest, type ClientRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { fixtures, multipartForm, type FormPart } from '../../../test/helpers/files.js';
import { jpegWithGps } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  files,
  postImages,
  posts,
  postTargets,
  siteRaces,
} from '../../db/schema/index.js';

// Images wait their turn and are processed outside any transaction (DEV-359): meanwhile no
// connection and no row lock is held, and whatever changed is seen before anything is stored.

/** Holds every image just before it is processed, as if a long queue were ahead of it. */
const queue = vi.hoisted(() => ({
  gate: null as Promise<void> | null,
  /** Images that reached the processing, held or not. */
  arrived: 0,
}));

vi.mock('./files.images.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./files.images.js')>();
  async function turn() {
    queue.arrived += 1;
    if (queue.gate) await queue.gate;
  }
  return {
    ...real,
    async processPrivateImage(...args: Parameters<typeof real.processPrivateImage>) {
      await turn();
      return real.processPrivateImage(...args);
    },
    async processPublicImage(...args: Parameters<typeof real.processPublicImage>) {
      await turn();
      return real.processPublicImage(...args);
    },
  };
});

const COOKIE = 'jp_session';
/** 12:00 in Rio Verde on 2026-12-01: a justification for November is still accepted. */
const NOW = new Date('2026-12-01T15:00:00Z');
/** After the deadline of November. */
const NOVEMBER_CLOSED = new Date('2026-12-20T15:00:00Z');

let now = NOW;
let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
let staff: Caller;
let photo: Buffer;
/** Another client: a change that waits for a lock fails after one second instead of hanging. */
let outside: postgres.Sql;
let openGate: (() => void) | null = null;
const sent: Promise<unknown>[] = [];
const db = () => connection.db;
const f = feedbackFixtures(db, () => app, 'photo-queue');

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  outside = postgres(database.url, {
    max: 2,
    onnotice: () => undefined,
    connection: { lock_timeout: 1000 },
  });
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-photo-queue-'));
  app = await buildApp({
    config: testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir }),
    db: connection.db,
    now: () => now,
  });
  staff = await f.caller(['management']);
  photo = await jpegWithGps(300, 200);
});

beforeEach(() => {
  now = NOW;
  queue.arrived = 0;
});

afterEach(async () => {
  release();
  // A test that failed half-way leaves no upload running in the next one.
  await Promise.allSettled(sent.splice(0));
});

afterAll(async () => {
  await app.close();
  await outside.end();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

function hold(): void {
  queue.arrived = 0;
  queue.gate = new Promise((resolve) => (openGate = resolve));
}

function release(): void {
  openGate?.();
  openGate = null;
  queue.gate = null;
}

const untilArrived = (count: number) =>
  vi.waitFor(() => expect(queue.arrived).toBe(count), { timeout: 5000, interval: 10 });

function send(method: 'PUT' | 'POST', url: string, who: Caller, parts: FormPart[]) {
  const { payload, headers } = multipartForm(parts);
  const response = app.inject({
    method,
    url,
    headers: { ...headers, origin: TEST_APP_URL },
    cookies: { [COOKIE]: who.cookie },
    payload,
  });
  sent.push(response);
  return response;
}

async function createPost(
  author: Caller = staff,
  { isPublic = false, groupId }: { isPublic?: boolean; groupId?: string } = {},
): Promise<string> {
  const [post] = await db()
    .insert(posts)
    .values({
      type: 'notice',
      title: 'Aviso',
      body: 'Corpo',
      authorUserId: author.userId,
      isPublic,
    })
    .returning({ id: posts.id });
  await db()
    .insert(postTargets)
    .values(
      groupId === undefined
        ? { postId: post!.id, kind: 'everyone' }
        : { postId: post!.id, kind: 'group', groupId },
    );
  return post!.id;
}

const sendPostImage = (postId: string, who: Caller = staff, content = photo) =>
  send('PUT', `/api/posts/${postId}/images`, who, [{ name: 'file', filename: 'foto', content }]);
const sendAthletePhoto = (athleteId: string, who: Caller = staff, content = photo) =>
  send('PUT', `/api/athletes/${athleteId}/photo`, who, [
    { name: 'photo', filename: 'foto', content },
  ]);
const sendOwnPhoto = (who: Caller, content = photo) =>
  send('PUT', '/api/me/photo', who, [{ name: 'photo', filename: 'foto', content }]);
const sendJustification = (athleteId: string, who: Caller, content = photo) =>
  send('POST', `/api/athletes/${athleteId}/attendance/justifications`, who, [
    { name: 'fromDate', value: '2026-11-20' },
    { name: 'toDate', value: '2026-11-22' },
    { name: 'reason', value: 'Consulta' },
    { name: 'file', filename: 'atestado', content },
  ]);
function publish(postId: string, who: Caller = staff) {
  const response = f.call('PATCH', `/api/posts/${postId}`, who, { isPublic: true });
  sent.push(response);
  return response;
}

const imagesOf = (postId: string) =>
  db()
    .select({ fileId: postImages.fileId, publicFileId: postImages.publicFileId })
    .from(postImages)
    .where(eq(postImages.postId, postId));

async function personOf(athleteId: string): Promise<string> {
  const [row] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  return row!.personId;
}

async function everythingStored() {
  const entries = await readdir(storageDir, { recursive: true, withFileTypes: true });
  return {
    objects: entries.filter((entry) => entry.isFile()).length,
    rows: (await db().select({ id: files.id }).from(files)).length,
  };
}

const revokeSessions = (who: Caller) =>
  outside`update auth_sessions set revoked_at = now() where user_id = ${who.userId}`;
const removeRoles = (who: Caller) => outside`delete from user_roles where user_id = ${who.userId}`;
const deletePerson = (personId: string) =>
  outside`update people set deleted_at = now() where id = ${personId}`;
const deletePost = (postId: string) =>
  outside`update posts set deleted_at = now(), deleted_by = author_user_id where id = ${postId}`;

/** How many server connections of the app sit inside an open transaction. */
async function openTransactions(): Promise<number> {
  const [row] = await outside<{ n: number }[]>`
    select count(*)::int as n from pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid() and xact_start is not null
  `;
  return row!.n;
}

describe('while images wait', () => {
  it('nine uploads through the four routes hold no connection and no row', async () => {
    const postIds = [await createPost(staff, { isPublic: true }), await createPost()];
    const athleteIds = [await f.createAthlete(), await f.createAthlete()];
    const who = await f.caller();
    const guardian = await f.guardianOf(athleteIds[0]!);
    hold();

    const uploads = [
      sendPostImage(postIds[0]!),
      sendPostImage(postIds[0]!),
      sendPostImage(postIds[1]!),
      sendAthletePhoto(athleteIds[0]!),
      sendAthletePhoto(athleteIds[1]!),
      sendOwnPhoto(who),
      sendJustification(athleteIds[0]!, guardian),
      sendJustification(athleteIds[0]!, guardian),
      sendJustification(athleteIds[1]!, staff),
    ];
    await untilArrived(9);

    expect(await openTransactions()).toBe(0);
    const personIds = [who.personId, ...(await Promise.all(athleteIds.map(personOf)))];
    await outside.begin(async (sql) => {
      await sql`select id from posts where id = any(${postIds}) for update nowait`;
      await sql`select id from athletes where id = any(${athleteIds}) for update nowait`;
      await sql`select id from people where id = any(${personIds}) for update nowait`;
    });
    // The whole pool answers: another ten requests at once are served.
    const others = await Promise.all(
      Array.from({ length: 10 }, () => f.call('GET', '/api/posts', staff)),
    );
    expect(others.map((response) => response.statusCode)).toEqual(Array(10).fill(200));

    release();
    const answers = (await Promise.all(uploads)).map((response) => response.statusCode);
    expect(answers).toEqual([201, 201, 201, 204, 204, 204, 201, 201, 201]);
  });

  it('the public copy of a new post image holds no connection and no row', async () => {
    const postId = await createPost(staff, { isPublic: true });
    hold();
    const upload = sendPostImage(postId);
    await untilArrived(1);
    // Lets the private image through and holds the public copy.
    release();
    hold();
    await untilArrived(1);

    expect(await openTransactions()).toBe(0);
    await outside`select id from posts where id = ${postId} for update nowait`;

    release();
    expect((await upload).statusCode).toBe(201);
    const [image] = await imagesOf(postId);
    expect(image!.publicFileId).not.toBeNull();
  });

  it('publishing a post with images holds no connection and no row while they are copied', async () => {
    const postId = await createPost();
    for (let i = 0; i < 2; i++) expect((await sendPostImage(postId)).statusCode).toBe(201);
    hold();
    const publishing = publish(postId);
    await untilArrived(1);

    expect(await openTransactions()).toBe(0);
    await outside`select id from posts where id = ${postId} for update nowait`;

    release();
    expect((await publishing).statusCode).toBe(200);
    for (const image of await imagesOf(postId)) expect(image.publicFileId).not.toBeNull();
  });

  it('an image for the public site holds no connection', async () => {
    hold();
    const upload = send('POST', '/api/site/images', staff, [
      { name: 'purpose', value: 'hero' },
      { name: 'file', filename: 'foto', content: photo },
    ]);
    await untilArrived(1);
    expect(await openTransactions()).toBe(0);
    release();
    expect((await upload).statusCode).toBe(201);
  });

  it('copying a year of races holds no connection, and a shared banner gets one copy each', async () => {
    const banner = await send('POST', '/api/site/images', staff, [
      { name: 'purpose', value: 'race' },
      { name: 'file', filename: 'foto', content: photo },
    ]);
    const { fileId: imageFileId } = banner.json<{ fileId: string }>();
    expect(imageFileId).toBeDefined();
    await db()
      .insert(siteRaces)
      .values(
        ['1ª Etapa', '2ª Etapa'].map((title, i) => ({
          circuitYear: 2026,
          title,
          raceDate: `2026-04-0${i + 1}`,
          city: 'Rio Verde',
          imageFileId,
        })),
      );
    hold();
    const copying = f.call('POST', '/api/site/races/copy-year', staff, {
      fromYear: 2026,
      toYear: 2027,
    });
    sent.push(copying);
    await untilArrived(1);
    expect(await openTransactions()).toBe(0);
    release();

    const response = await copying;
    expect(response.statusCode, response.body).toBe(201);
    const { items } = response.json<{ items: { imageFileId: string }[] }>();
    expect(new Set([imageFileId, ...items.map((race) => race.imageFileId)]).size).toBe(3);
  });
});

/**
 * One upload whose world changes while its image waits. The answer must be the refusal the same
 * request gets when it is sent after the change, and nothing may be left behind.
 */
interface Change {
  name: string;
  status: number;
  code: string;
  arrange(): Promise<{
    send: () => Promise<LightMyRequestResponse>;
    change: () => Promise<unknown>;
  }>;
}

async function coachPost() {
  const coach = await f.caller(['coach']);
  const groupId = await f.createGroup(coach);
  return { coach, groupId, postId: await createPost(coach, { groupId }) };
}

const CHANGES: Change[] = [
  {
    name: 'post image: the post is deleted',
    status: 404,
    code: 'post_not_found',
    async arrange() {
      const postId = await createPost();
      return { send: () => sendPostImage(postId), change: () => deletePost(postId) };
    },
  },
  {
    name: 'post image: the post now goes to everyone, which a coach may not write to',
    status: 403,
    code: 'forbidden',
    async arrange() {
      const { coach, postId } = await coachPost();
      return {
        send: () => sendPostImage(postId, coach),
        change: () =>
          outside`update post_targets set kind = 'everyone', group_id = null where post_id = ${postId}`,
      };
    },
  },
  {
    name: 'post image: the coach leaves the group of the post',
    status: 403,
    code: 'forbidden',
    async arrange() {
      const { coach, groupId, postId } = await coachPost();
      return {
        send: () => sendPostImage(postId, coach),
        change: () => outside`delete from group_coaches where group_id = ${groupId}`,
      };
    },
  },
  {
    name: 'post image: the post reaches its six images',
    status: 409,
    code: 'too_many_images',
    async arrange() {
      const postId = await createPost();
      expect((await sendPostImage(postId)).statusCode).toBe(201);
      const [image] = await imagesOf(postId);
      return {
        send: () => sendPostImage(postId),
        async change() {
          for (let position = 1; position < 6; position++) {
            const [copy] = await outside<{ id: string }[]>`
              insert into files (storage_key, bucket, original_name, mime_type, size_bytes, kind)
              select gen_random_uuid(), bucket, original_name, mime_type, size_bytes, kind
              from files where id = ${image!.fileId} returning id
            `;
            await outside`
              insert into post_images (post_id, file_id, position)
              values (${postId}, ${copy!.id}, ${position})
            `;
          }
        },
      };
    },
  },
  {
    name: 'post image: the sender loses the management role',
    status: 403,
    code: 'forbidden',
    async arrange() {
      const [postId, sender] = [await createPost(), await f.caller(['management'])];
      return { send: () => sendPostImage(postId, sender), change: () => removeRoles(sender) };
    },
  },
  {
    name: 'post image: the session is revoked',
    status: 401,
    code: 'unauthorized',
    async arrange() {
      const [postId, sender] = [await createPost(), await f.caller(['management'])];
      return { send: () => sendPostImage(postId, sender), change: () => revokeSessions(sender) };
    },
  },
  {
    name: 'athlete photo: the athlete is deleted',
    status: 404,
    code: 'not_found',
    async arrange() {
      const athleteId = await f.createAthlete();
      const personId = await personOf(athleteId);
      return { send: () => sendAthletePhoto(athleteId), change: () => deletePerson(personId) };
    },
  },
  {
    name: 'athlete photo: the guardian is unlinked',
    status: 404,
    code: 'not_found',
    async arrange() {
      const athleteId = await f.createAthlete();
      const guardian = await f.guardianOf(athleteId);
      return {
        send: () => sendAthletePhoto(athleteId, guardian),
        change: () => outside`delete from athlete_guardians where athlete_id = ${athleteId}`,
      };
    },
  },
  {
    name: 'athlete photo: the sender loses the management role',
    status: 404,
    code: 'not_found',
    async arrange() {
      const [athleteId, sender] = [await f.createAthlete(), await f.caller(['management'])];
      return { send: () => sendAthletePhoto(athleteId, sender), change: () => removeRoles(sender) };
    },
  },
  {
    name: 'own photo: the session is revoked',
    status: 401,
    code: 'unauthorized',
    async arrange() {
      const who = await f.caller();
      return { send: () => sendOwnPhoto(who), change: () => revokeSessions(who) };
    },
  },
  {
    name: 'own photo: the user is deactivated',
    status: 401,
    code: 'unauthorized',
    async arrange() {
      const who = await f.caller();
      return {
        send: () => sendOwnPhoto(who),
        change: () => outside`update users set status = 'inactive' where id = ${who.userId}`,
      };
    },
  },
  {
    name: 'own photo: the password expires',
    status: 403,
    code: 'password_expired',
    async arrange() {
      const who = await f.caller();
      return {
        send: () => sendOwnPhoto(who),
        change: () =>
          outside`update users set password_expires_at = '2026-11-01' where id = ${who.userId}`,
      };
    },
  },
  {
    name: 'justification: the athlete is deleted',
    status: 404,
    code: 'athlete_not_found',
    async arrange() {
      const athleteId = await f.createAthlete();
      const personId = await personOf(athleteId);
      return {
        send: () => sendJustification(athleteId, staff),
        change: () => deletePerson(personId),
      };
    },
  },
  {
    name: 'justification: the guardian is unlinked',
    status: 404,
    code: 'athlete_not_found',
    async arrange() {
      const athleteId = await f.createAthlete();
      const guardian = await f.guardianOf(athleteId);
      return {
        send: () => sendJustification(athleteId, guardian),
        change: () => outside`delete from athlete_guardians where athlete_id = ${athleteId}`,
      };
    },
  },
  {
    name: 'justification: the month closes',
    status: 409,
    code: 'attendance_month_closed',
    async arrange() {
      const athleteId = await f.createAthlete();
      const guardian = await f.guardianOf(athleteId);
      return {
        send: () => sendJustification(athleteId, guardian),
        change: () => Promise.resolve((now = NOVEMBER_CLOSED)),
      };
    },
  },
  {
    name: 'justification: the session is revoked',
    status: 401,
    code: 'unauthorized',
    async arrange() {
      const athleteId = await f.createAthlete();
      const guardian = await f.guardianOf(athleteId);
      return {
        send: () => sendJustification(athleteId, guardian),
        change: () => revokeSessions(guardian),
      };
    },
  },
];

describe('what changed while the image waited', () => {
  it.each(CHANGES)('$name: $status $code, and nothing stays', async (scenario) => {
    const { send: sendIt, change } = await scenario.arrange();
    hold();
    const waiting = sendIt();
    await untilArrived(1);
    await change();
    const before = await everythingStored();
    release();

    const response = await waiting;

    expect(response.statusCode, response.body).toBe(scenario.status);
    expect(errorOf(response).code).toBe(scenario.code);
    expect(await everythingStored()).toEqual(before);
    // The same refusal, word for word, as when the change came before the request.
    const after = await sendIt();
    expect({ status: after.statusCode, body: after.body }).toEqual({
      status: response.statusCode,
      body: response.body,
    });
  });

  it('a post that became public meanwhile gets the public copy of the new image', async () => {
    const postId = await createPost();
    hold();
    const waiting = sendPostImage(postId);
    await untilArrived(1);
    await outside`update posts set is_public = true where id = ${postId}`;
    release();

    expect((await waiting).statusCode).toBe(201);
    const [image] = await imagesOf(postId);
    expect(image!.publicFileId).not.toBeNull();
  });

  it('a post that stopped being public meanwhile keeps no public copy, not even its object', async () => {
    const postId = await createPost(staff, { isPublic: true });
    hold();
    const waiting = sendPostImage(postId);
    await untilArrived(1);
    release();
    hold();
    // The public copy is being made.
    await untilArrived(1);
    await outside`update posts set is_public = false where id = ${postId}`;
    const before = await everythingStored();
    release();

    expect((await waiting).statusCode).toBe(201);
    const [image] = await imagesOf(postId);
    expect(image!.publicFileId).toBeNull();
    // One private image was added, and nothing else.
    expect(await everythingStored()).toEqual({
      objects: before.objects + 1,
      rows: before.rows + 1,
    });
  });

  it.each([
    ['the post is deleted', 404, 'post_not_found', (postId: string) => deletePost(postId)],
    [
      'the sender loses the management role',
      403,
      'forbidden',
      (_postId: string, who: Caller) => removeRoles(who),
    ],
    [
      'the session is revoked',
      401,
      'unauthorized',
      (_postId: string, who: Caller) => revokeSessions(who),
    ],
  ] as const)(
    'publishing a post: %s while its images are copied: %i %s, and no copy stays',
    async (_name, status, code, change) => {
      const [postId, sender] = [await createPost(), await f.caller(['management'])];
      for (let i = 0; i < 2; i++) expect((await sendPostImage(postId)).statusCode).toBe(201);
      const before = await everythingStored();
      hold();
      const publishing = publish(postId, sender);
      await untilArrived(1);
      await change(postId, sender);
      release();

      const response = await publishing;
      expect(response.statusCode, response.body).toBe(status);
      expect(errorOf(response).code).toBe(code);
      expect(await everythingStored()).toEqual(before);
      const [post] = await db().select().from(posts).where(eq(posts.id, postId));
      expect(post!.isPublic).toBe(false);
    },
  );

  it('two people publishing the same post at once leave one copy of each image', async () => {
    const postId = await createPost();
    expect((await sendPostImage(postId)).statusCode).toBe(201);
    const before = await everythingStored();
    hold();
    const both = [publish(postId), publish(postId)];
    await vi.waitFor(() => expect(queue.arrived).toBeGreaterThan(0), { timeout: 5000 });
    release();

    expect((await Promise.all(both)).map((response) => response.statusCode)).toEqual([200, 200]);
    expect(await everythingStored()).toEqual({
      objects: before.objects + 1,
      rows: before.rows + 1,
    });
  });
});

describe('a refusal that needs no image', () => {
  const outsider = () => f.caller();

  it.each([
    [
      'post image of an outsider',
      async () => sendPostImage(await createPost(), await outsider()),
      403,
    ],
    [
      'athlete photo of an outsider',
      async () => sendAthletePhoto(await f.createAthlete(), await outsider()),
      404,
    ],
    [
      'justification of an outsider',
      async () => sendJustification(await f.createAthlete(), await outsider()),
      404,
    ],
    [
      'post image of a post that has six',
      async () => {
        const postId = await createPost();
        for (let i = 0; i < 6; i++) expect((await sendPostImage(postId)).statusCode).toBe(201);
        queue.arrived = 0;
        // Not even an image: a full post answers before the file is looked at.
        return sendPostImage(postId, staff, fixtures.html());
      },
      409,
    ],
    [
      'justification of a closed month',
      async () => {
        const athleteId = await f.createAthlete();
        now = NOVEMBER_CLOSED;
        return sendJustification(athleteId, staff, fixtures.html());
      },
      409,
    ],
  ])('%s: the image is never processed', async (_name, sendIt, status) => {
    expect((await sendIt()).statusCode).toBe(status);
    expect(queue.arrived).toBe(0);
  });
});

describe('a transaction that fails after the image was processed', () => {
  async function failingInsert<T>(
    table: 'attendance_justifications' | 'audit_logs',
    work: () => Promise<T>,
  ): Promise<T> {
    await outside.unsafe(`
      create or replace function fail_photo_queue_test() returns trigger as $$
      begin raise exception 'simulated failure'; end; $$ language plpgsql;
      create trigger fail_photo_queue_test_trg before insert on ${table}
      for each row execute function fail_photo_queue_test();
    `);
    try {
      return await work();
    } finally {
      await outside.unsafe(`drop trigger fail_photo_queue_test_trg on ${table}`);
    }
  }

  it.each([
    [
      'post image of a public post',
      'audit_logs',
      async () => {
        const postId = await createPost(staff, { isPublic: true });
        return () => sendPostImage(postId);
      },
    ],
    [
      'athlete photo',
      'audit_logs',
      async () => {
        const athleteId = await f.createAthlete();
        return () => sendAthletePhoto(athleteId);
      },
    ],
    [
      'own photo',
      'audit_logs',
      async () => {
        const who = await f.caller();
        return () => sendOwnPhoto(who);
      },
    ],
    [
      'justification',
      'attendance_justifications',
      async () => {
        const athleteId = await f.createAthlete();
        return () => sendJustification(athleteId, staff);
      },
    ],
  ] as const)('%s: no row and no object stays', async (_name, table, arrange) => {
    const sendIt = await arrange();
    const before = await everythingStored();
    const response = await failingInsert(table, sendIt);
    expect(response.statusCode).toBe(500);
    expect(await everythingStored()).toEqual(before);
  });
});

describe('upload slots', () => {
  it('stay taken while the images wait, and are all free afterwards, whatever the answers', async () => {
    const athleteId = await f.createAthlete();
    hold();
    const uploads = [
      sendAthletePhoto(athleteId),
      sendAthletePhoto(athleteId, staff, Buffer.concat([photo.subarray(0, 400), Buffer.alloc(99)])),
      sendAthletePhoto(athleteId),
    ];
    await untilArrived(3);
    expect((await sendAthletePhoto(athleteId)).statusCode).toBe(429);
    release();
    expect((await Promise.all(uploads)).map((r) => r.statusCode)).toEqual([204, 400, 204]);

    hold();
    const again = [1, 2, 3].map(() => sendAthletePhoto(athleteId));
    await untilArrived(3);
    release();
    expect((await Promise.all(again)).map((r) => r.statusCode)).toEqual([204, 204, 204]);
  });

  it('are freed when the clients leave, before the end of the body or while the image waits', async () => {
    const athleteId = await f.createAthlete();
    if (!app.server.listening) await app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = app.server.address() as AddressInfo;
    const { payload, headers } = multipartForm([
      { name: 'photo', filename: 'foto', content: photo },
    ]);
    const connect = (bytes: Buffer) => {
      const request = httpRequest({
        host: '127.0.0.1',
        port,
        method: 'PUT',
        path: `/api/athletes/${athleteId}/photo`,
        headers: {
          ...headers,
          'content-length': payload.length,
          origin: TEST_APP_URL,
          cookie: `${COOKIE}=${staff.cookie}`,
        },
      });
      request.on('error', () => undefined);
      request.write(bytes);
      return request;
    };
    hold();
    const waiting = [connect(payload), connect(payload)];
    await untilArrived(2);
    // The third one never ends its body. If a probe below had the slot at that moment, it is
    // answered 429 and connects again.
    const cut: ClientRequest[] = [];
    const connectCut = () => {
      const request = connect(payload.subarray(0, payload.length - 100));
      request.on('response', connectCut);
      cut.push(request);
    };
    connectCut();
    // Refused for its content, so a probe that finds a free slot does not wait with the others.
    const probe = () => sendAthletePhoto(athleteId, staff, Buffer.from('not an image'));
    await vi.waitFor(async () => expect((await probe()).statusCode).toBe(429), {
      timeout: 5000,
      interval: 50,
    });
    for (const request of [...waiting, ...cut]) request.destroy();
    release();

    // Every slot comes back: three uploads are held at the same time again.
    await vi.waitFor(
      async () => {
        const answers = await Promise.all([1, 2, 3].map(() => sendAthletePhoto(athleteId)));
        expect(answers.map((response) => response.statusCode)).toEqual([204, 204, 204]);
      },
      { timeout: 5000, interval: 50 },
    );
  });
});

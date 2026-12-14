import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { multipartForm } from '../../../test/helpers/files.js';
import { pngImage } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  events,
  foundationSettings,
  postImages,
  posts,
  postTargets,
  sitePartners,
  siteRaces,
  siteSettings,
} from '../../db/schema/index.js';

// On-demand site revalidation (M9-5, M9-D12): every public-content change fires one POST after
// commit with `x-revalidate-secret`, private changes stay quiet, and receiver failures never fail
// or delay the write or leak secrets into logs.

const NOW = new Date('2027-03-01T12:00:00Z');
const SECRET = 'int-test-revalidate-secret-xyz';
const URL_CRED = 'int-url-cred-secret-xyz';

interface ReceivedCall {
  method: string | undefined;
  url: string | undefined;
  secret: string | string[] | undefined;
}

type ReceiverMode = 'ok' | 'error-500' | 'hang';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
let receiver: Server;
let receiverUrl: string;
let receiverMode: ReceiverMode = 'ok';
let received: ReceivedCall[] = [];
let logLines = '';

const db = () => connection.db;
const f = feedbackFixtures(db, () => app, 'site-revalidate');
const { caller, call } = f;

let staff: Caller;

async function waitForCalls(expected: number, timeoutMs = 600): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (received.length < expected) {
    if (Date.now() >= deadline) {
      throw new Error(`Expected ${expected} revalidation call(s), got ${received.length}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  // Brief settle to catch any accidental duplicate calls.
  await new Promise((resolve) => setTimeout(resolve, 40));
}

async function expectNoCalls(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 80));
  expect(received).toHaveLength(0);
}

async function waitForLog(substring: string, timeoutMs = 1_500): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!logLines.includes(substring)) {
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for log containing "${substring}". Logs: ${logLines}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

async function publicImage(purpose: 'hero' | 'about' | 'race' | 'logo' = 'race'): Promise<string> {
  const stored = await app.files.storePublicImage(db(), {
    bytes: await pngImage(600, 400),
    purpose,
    uploadedBy: staff.userId,
  });
  return stored.id;
}

beforeAll(async () => {
  receiver = createServer((req: IncomingMessage, res: ServerResponse) => {
    received.push({
      method: req.method,
      url: req.url,
      secret: req.headers['x-revalidate-secret'],
    });
    if (receiverMode === 'hang') return;
    if (receiverMode === 'error-500') {
      res.writeHead(500);
      res.end('server error');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ revalidated: true }));
  });
  await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve));
  const { port } = receiver.address() as AddressInfo;
  receiverUrl = `http://127.0.0.1:${port}/api/revalidate?token=${URL_CRED}`;

  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-site-revalidate-'));

  const logStream = new Writable({
    write(chunk, _encoding, callback) {
      logLines += String(chunk);
      callback();
    },
  });

  app = await buildApp({
    config: testConfig(database.url, {
      logLevel: 'warn',
      storageDriver: 'local',
      localStorageDir: storageDir,
      siteRevalidate: { url: receiverUrl, secret: SECRET },
    }),
    db: connection.db,
    logStream,
    now: () => NOW,
    siteRevalidateTimeoutMs: 150,
  });

  staff = await caller(['management']);
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  receiver.closeAllConnections();
  await new Promise<void>((resolve) => receiver.close(() => resolve()));
  await rm(storageDir, { recursive: true, force: true });
});

beforeEach(async () => {
  receiverMode = 'ok';
  received = [];
  logLines = '';
  await db().delete(siteRaces);
  await db().delete(sitePartners);
  await db().delete(siteSettings);
  await db().delete(postImages);
  await db().delete(postTargets);
  await db().delete(posts);
  await db().delete(events);
  await db().delete(foundationSettings);
  await db().insert(siteSettings).values({ id: 1, activeCircuitYear: 2027 });
  await db().insert(foundationSettings).values({ id: 1, name: 'Escolinha JP' });
});

describe('site revalidation triggers (M9-D12)', () => {
  it('revalidates on site settings update with the configured header', async () => {
    const res = await call('PATCH', '/api/site/settings', staff, {
      heroHeadline: 'Circuito 2027',
    });
    expect(res.statusCode).toBe(200);

    await waitForCalls(1);
    expect(received).toEqual([
      { method: 'POST', url: `/api/revalidate?token=${URL_CRED}`, secret: SECRET },
    ]);

    // A rejected write never triggers revalidation.
    received = [];
    const bad = await call('PATCH', '/api/site/settings', staff, {
      instagramUrl: 'http://insecure.example.org',
    });
    expect(bad.statusCode).toBe(400);
    await expectNoCalls();
  });

  it('revalidates once per race create, update, delete, and once for copy-year of 4 races', async () => {
    const bannerId = await publicImage('race');
    const created = await call('POST', '/api/site/races', staff, {
      circuitYear: 2027,
      title: '1ª Etapa',
      raceDate: '2027-04-05',
      city: 'Rio Verde',
      imageFileId: bannerId,
    });
    expect(created.statusCode).toBe(201);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    const raceId = created.json<{ id: string }>().id;
    received = [];

    const updated = await call('PATCH', `/api/site/races/${raceId}`, staff, {
      title: '1ª Etapa — Atualizada',
    });
    expect(updated.statusCode).toBe(200);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    // Seed 3 more races in 2027 so copy-year copies 4 races at once.
    for (const [idx, date] of ['2027-06-05', '2027-08-05', '2027-10-05'].entries()) {
      await db()
        .insert(siteRaces)
        .values({
          circuitYear: 2027,
          title: `${idx + 2}ª Etapa`,
          raceDate: date,
          city: 'Rio Verde',
          imageFileId: await publicImage('race'),
        });
    }
    received = [];

    const copied = await call('POST', '/api/site/races/copy-year', staff, {
      fromYear: 2027,
      toYear: 2028,
    });
    expect(copied.statusCode).toBe(201);
    expect(copied.json<{ items: unknown[] }>().items).toHaveLength(4);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    received = [];
    const deleted = await call('DELETE', `/api/site/races/${raceId}`, staff);
    expect(deleted.statusCode).toBe(204);
    await waitForCalls(1);
    expect(received).toHaveLength(1);
  });

  it('revalidates on partner create, update, move, and delete', async () => {
    const logo1 = await publicImage('logo');
    const logo2 = await publicImage('logo');

    const p1 = await call('POST', '/api/site/partners', staff, {
      kind: 'sponsor',
      name: 'Parceiro A',
      logoFileId: logo1,
    });
    expect(p1.statusCode).toBe(201);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    received = [];
    const p2 = await call('POST', '/api/site/partners', staff, {
      kind: 'sponsor',
      name: 'Parceiro B',
      logoFileId: logo2,
    });
    expect(p2.statusCode).toBe(201);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    const p1Id = p1.json<{ id: string }>().id;
    const p2Id = p2.json<{ id: string }>().id;

    received = [];
    const edited = await call('PATCH', `/api/site/partners/${p1Id}`, staff, {
      name: 'Parceiro A Editado',
    });
    expect(edited.statusCode).toBe(200);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    received = [];
    const moved = await call('POST', `/api/site/partners/${p2Id}/move`, staff, {
      direction: 'up',
    });
    expect(moved.statusCode).toBe(200);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    received = [];
    const deleted = await call('DELETE', `/api/site/partners/${p1Id}`, staff);
    expect(deleted.statusCode).toBe(204);
    await waitForCalls(1);
    expect(received).toHaveLength(1);
  });

  it('revalidates on public post lifecycle and stays quiet on non-public posts', async () => {
    // 1. Create non-public post -> no call.
    const privateCreated = await call('POST', '/api/posts', staff, {
      type: 'news',
      title: 'Aviso interno',
      body: 'Somente para o mural.',
      targets: [{ kind: 'everyone' }],
      isPublic: false,
    });
    expect(privateCreated.statusCode).toBe(201);
    await expectNoCalls();
    const postId = privateCreated.json<{ id: string }>().id;

    // 2. Edit non-public post (stays non-public) -> no call.
    const privateEdited = await call('PATCH', `/api/posts/${postId}`, staff, {
      title: 'Aviso interno editado',
    });
    expect(privateEdited.statusCode).toBe(200);
    await expectNoCalls();

    // 3. Turn non-public post public -> 1 call.
    const published = await call('PATCH', `/api/posts/${postId}`, staff, {
      isPublic: true,
    });
    expect(published.statusCode).toBe(200);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    // 4. Edit public post -> 1 call.
    received = [];
    const publicEdited = await call('PATCH', `/api/posts/${postId}`, staff, {
      title: 'Notícia pública editada',
    });
    expect(publicEdited.statusCode).toBe(200);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    // 5. Turn public post non-public -> 1 call.
    received = [];
    const unpublished = await call('PATCH', `/api/posts/${postId}`, staff, {
      isPublic: false,
    });
    expect(unpublished.statusCode).toBe(200);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    // 6. Delete non-public post -> no call.
    received = [];
    const privateDeleted = await call('DELETE', `/api/posts/${postId}`, staff);
    expect(privateDeleted.statusCode).toBe(204);
    await expectNoCalls();

    // 7. Create public post directly -> 1 call; delete public post -> 1 call.
    received = [];
    const publicCreated = await call('POST', '/api/posts', staff, {
      type: 'news',
      title: 'Notícia pública',
      body: 'Texto público.',
      targets: [{ kind: 'everyone' }],
      isPublic: true,
    });
    expect(publicCreated.statusCode).toBe(201);
    await waitForCalls(1);
    expect(received).toHaveLength(1);
    const publicPostId = publicCreated.json<{ id: string }>().id;

    received = [];
    const publicDeleted = await call('DELETE', `/api/posts/${publicPostId}`, staff);
    expect(publicDeleted.statusCode).toBe(204);
    await waitForCalls(1);
    expect(received).toHaveLength(1);
  });

  it('revalidates once when an image is added to or removed from a public post, and stays quiet for non-public posts', async () => {
    const uploadToPost = async (targetPostId: string) => {
      const form = multipartForm([
        {
          name: 'file',
          filename: 'foto.png',
          content: await pngImage(600, 400),
          contentType: 'image/png',
        },
        { name: 'caption', value: 'Pódio' },
      ]);
      return app.inject({
        method: 'PUT',
        url: `/api/posts/${targetPostId}/images`,
        headers: { ...form.headers, origin: TEST_APP_URL },
        cookies: { jp_session: staff.cookie },
        payload: form.payload,
      });
    };

    // Public post: adding and removing an image each fire one revalidation.
    const pub = await call('POST', '/api/posts', staff, {
      type: 'news',
      title: 'Post público com imagem',
      body: 'Corpo do post.',
      targets: [{ kind: 'everyone' }],
      isPublic: true,
    });
    expect(pub.statusCode).toBe(201);
    await waitForCalls(1);
    const publicPostId = pub.json<{ id: string }>().id;

    received = [];
    const added = await uploadToPost(publicPostId);
    expect(added.statusCode).toBe(201);
    await waitForCalls(1);
    expect(received).toHaveLength(1);
    const addedFileId = added.json<{ fileId: string }>().fileId;

    received = [];
    const removed = await call('DELETE', `/api/posts/${publicPostId}/images/${addedFileId}`, staff);
    expect(removed.statusCode).toBe(204);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    // Non-public post: adding and removing an image stay quiet.
    received = [];
    const priv = await call('POST', '/api/posts', staff, {
      type: 'news',
      title: 'Post interno com imagem',
      body: 'Somente mural.',
      targets: [{ kind: 'everyone' }],
      isPublic: false,
    });
    expect(priv.statusCode).toBe(201);
    const privatePostId = priv.json<{ id: string }>().id;

    const privAdded = await uploadToPost(privatePostId);
    expect(privAdded.statusCode).toBe(201);
    await expectNoCalls();
    const privFileId = privAdded.json<{ fileId: string }>().fileId;

    const privRemoved = await call(
      'DELETE',
      `/api/posts/${privatePostId}/images/${privFileId}`,
      staff,
    );
    expect(privRemoved.statusCode).toBe(204);
    await expectNoCalls();
  });

  it('revalidates when event show_on_website or public event dates change, and stays quiet for hidden events', async () => {
    // 1. Create hidden event -> no call.
    const hidden = await call('POST', '/api/events', staff, {
      title: 'Treino interno',
      type: 'foundation_event',
      access: 'open',
      startsAt: '2027-04-10T10:00:00Z',
      endsAt: '2027-04-10T12:00:00Z',
      showOnWebsite: false,
    });
    expect(hidden.statusCode).toBe(201);
    await expectNoCalls();
    const eventId = hidden.json<{ id: string }>().id;

    // 2. Change dates of a hidden event -> no call.
    const hiddenDates = await call('PATCH', `/api/events/${eventId}`, staff, {
      startsAt: '2027-04-11T10:00:00Z',
      endsAt: '2027-04-11T12:00:00Z',
    });
    expect(hiddenDates.statusCode).toBe(200);
    await expectNoCalls();

    // 3. Toggle showOnWebsite to true -> 1 call.
    const shown = await call('PATCH', `/api/events/${eventId}`, staff, {
      showOnWebsite: true,
    });
    expect(shown.statusCode).toBe(200);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    // 4. Change dates of a website event -> 1 call.
    received = [];
    const publicDates = await call('PATCH', `/api/events/${eventId}`, staff, {
      startsAt: '2027-04-12T10:00:00Z',
      endsAt: '2027-04-12T12:00:00Z',
    });
    expect(publicDates.statusCode).toBe(200);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    // 5. Toggle showOnWebsite back to false -> 1 call.
    received = [];
    const hiddenAgain = await call('PATCH', `/api/events/${eventId}`, staff, {
      showOnWebsite: false,
    });
    expect(hiddenAgain.statusCode).toBe(200);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    // 6. Cancel a website event -> 1 call.
    received = [];
    const shown2 = await call('POST', '/api/events', staff, {
      title: 'Evento no site',
      type: 'foundation_event',
      access: 'open',
      startsAt: '2027-05-10T10:00:00Z',
      endsAt: '2027-05-10T12:00:00Z',
      showOnWebsite: true,
    });
    expect(shown2.statusCode).toBe(201);
    await waitForCalls(1);
    const shown2Id = shown2.json<{ id: string }>().id;

    received = [];
    const cancelled = await call('POST', `/api/events/${shown2Id}/cancel`, staff, {
      reason: 'Chuva forte',
    });
    expect(cancelled.statusCode).toBe(200);
    await waitForCalls(1);
    expect(received).toHaveLength(1);
  });

  it('revalidates when foundation settings change', async () => {
    const comp = await call('PATCH', '/api/settings/competitions', staff, {
      cbatClubCode: '1234',
      cbatClubAcronym: 'EJP',
    });
    expect(comp.statusCode).toBe(200);
    await waitForCalls(1);
    expect(received).toHaveLength(1);

    received = [];
    const att = await call('PATCH', '/api/settings/attendance', staff, {
      lowAttendanceThreshold: 70,
    });
    expect(att.statusCode).toBe(200);
    await waitForCalls(1);
    expect(received).toHaveLength(1);
  });

  it('leaves the write successful and logs without secrets when the receiver returns 500 or hangs', async () => {
    receiverMode = 'error-500';
    const res500 = await call('PATCH', '/api/site/settings', staff, {
      heroHeadline: 'Salvo mesmo com 500',
    });
    expect(res500.statusCode).toBe(200);
    expect(res500.json<{ heroHeadline: string }>().heroHeadline).toBe('Salvo mesmo com 500');
    await waitForLog('site revalidation');
    expect(logLines).not.toContain(SECRET);
    expect(logLines).not.toContain(URL_CRED);

    logLines = '';
    received = [];
    receiverMode = 'hang';
    const start = Date.now();
    const resHang = await call('PATCH', '/api/site/settings', staff, {
      heroHeadline: 'Salvo sem esperar timeout',
    });
    const elapsed = Date.now() - start;
    expect(resHang.statusCode).toBe(200);
    expect(elapsed).toBeLessThan(120);
    await waitForLog('site revalidation');
    expect(logLines).not.toContain(SECRET);
    expect(logLines).not.toContain(URL_CRED);
  });
});

import { mkdtemp, rm } from 'node:fs/promises';
import { get, type IncomingMessage } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adultForm, ENROLLMENT_TEST_NOW } from '../../../test/helpers/enrollment-forms.js';
import { fixtures, multipartForm } from '../../../test/helpers/files.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { documentTypes } from '../../db/schema/index.js';
import { seedCatalogDefaults } from '../catalogs/catalogs.seed.js';

/** Short on purpose: the production default is minutes (REQUEST_TIMEOUT_MS). */
const REQUEST_TIMEOUT_MS = 300;
/** How often Node looks for expired requests; its own default (30 s) would make the test slow. */
const CHECK_INTERVAL_MS = 50;
/** A generous upper bound for the server to close a stalled connection: a failure, not a wait. */
const CLOSE_BOUND_MS = 10_000;
const CAPACITY = 3;

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let port: number;
let storageDir: string;
let identityTypeId: string;
let releaseDownload: () => void = () => undefined;

let ipCounter = 1;
const nextIp = () => `10.126.0.${ipCounter++}`;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  await seedCatalogDefaults(connection.db);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-enrollment-timeout-'));
  app = await buildApp({
    config: testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir }),
    db: connection.db,
    now: () => ENROLLMENT_TEST_NOW,
    requestTimeoutMs: REQUEST_TIMEOUT_MS,
    connectionsCheckingIntervalMs: CHECK_INTERVAL_MS,
  });
  // A download that streams its first bytes, then waits for the test, like a big file on a slow
  // phone: it must outlive the request timeout, which only bounds receiving the request.
  app.get('/test/slow-download', (_request, reply) => {
    const body = new Readable({ read() {} });
    body.push('first part;');
    releaseDownload = () => {
      body.push('second part');
      body.push(null);
    };
    return reply.header('content-type', 'text/plain').send(body);
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  port = (app.server.address() as AddressInfo).port;
  const [identity] = await connection.db
    .select()
    .from(documentTypes)
    .where(eq(documentTypes.code, 'athlete_identity'));
  identityTypeId = identity!.id;
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

/** Resolves on the next `request` event of the server and after the hooks that run on it. */
function nextRequestHandled(): Promise<void> {
  return new Promise((resolve) => {
    app.server.once('request', () => setImmediate(resolve));
  });
}

interface StalledConnection {
  socket: Socket;
  /** Everything the server wrote back, once the server closed the connection. */
  closed: Promise<string>;
}

/**
 * A raw connection that sends the headers, the snapshot and the start of a file, then nothing
 * more: a client that stopped sending without closing. Resolves once the server started on it.
 */
async function stalledConnection(): Promise<StalledConnection> {
  const { payload, headers } = multipartForm([
    { name: 'snapshot', value: JSON.stringify(adultForm()) },
    { name: 'documentTypeIds', value: identityTypeId },
    { name: 'documents', filename: 'documento.pdf', content: fixtures.pdf(5000) },
  ]);
  const handled = nextRequestHandled();
  const socket = connect({ port, host: '127.0.0.1' });
  let received = '';
  socket.on('data', (chunk: Buffer) => (received += chunk.toString('latin1')));
  const closed = new Promise<string>((resolve, reject) => {
    const bound = setTimeout(
      () => reject(new Error(`server kept a stalled connection open for ${CLOSE_BOUND_MS} ms`)),
      CLOSE_BOUND_MS,
    );
    socket.on('close', () => {
      clearTimeout(bound);
      resolve(received);
    });
  });
  socket.write(
    'POST /api/public/enrollments HTTP/1.1\r\n' +
      `Host: 127.0.0.1:${port}\r\n` +
      `Origin: ${TEST_APP_URL}\r\n` +
      `Content-Type: ${headers['content-type']}\r\n` +
      `Content-Length: ${payload.length}\r\n\r\n`,
  );
  socket.write(payload.subarray(0, payload.length - 2000));
  await handled;
  return { socket, closed };
}

/** A complete valid submission through `inject`, from its own IP. */
async function submitStatus(): Promise<number> {
  const { payload, headers } = multipartForm([
    { name: 'snapshot', value: JSON.stringify(adultForm()) },
  ]);
  const response = await app.inject({
    method: 'POST',
    url: '/api/public/enrollments',
    remoteAddress: nextIp(),
    headers: { ...headers, origin: TEST_APP_URL },
    payload,
  });
  return response.statusCode;
}

describe('requests whose body never finishes', () => {
  it('closes a stalled upload after the request timeout and frees its slot', async () => {
    const stalled = await stalledConnection();

    const answer = await stalled.closed;

    expect(answer).toMatch(/^HTTP\/1\.1 408/);
    expect(await submitStatus()).toBe(201);
  });

  it('frees every slot after as many stalled uploads as there are slots', async () => {
    const stalled = [];
    for (let index = 0; index < CAPACITY; index++) stalled.push(await stalledConnection());
    // Every slot is taken while they hang.
    expect(await submitStatus()).toBe(429);

    const answers = await Promise.all(stalled.map((connection) => connection.closed));

    for (const answer of answers) expect(answer).toMatch(/^HTTP\/1\.1 408/);
    const statuses = await Promise.all(Array.from({ length: CAPACITY }, () => submitStatus()));
    expect(statuses).toEqual([201, 201, 201]);
  });

  it('does not cut a response that streams for longer than the request timeout', async () => {
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      get({ host: '127.0.0.1', port, path: '/test/slow-download' }, resolve).on('error', reject);
    });
    let body = '';
    const finished = new Promise<void>((resolve, reject) => {
      response.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
      response.on('end', resolve);
      response.on('error', reject);
      response.on('aborted', () => reject(new Error('the download was cut')));
    });

    // A stalled upload that started at the same time is closed by the timeout...
    const stalled = await stalledConnection();
    expect(await stalled.closed).toMatch(/^HTTP\/1\.1 408/);
    // ...while the download, whose request arrived whole, still streams to the end.
    releaseDownload();
    await finished;

    expect(response.statusCode).toBe(200);
    expect(body).toBe('first part;second part');
  });
});

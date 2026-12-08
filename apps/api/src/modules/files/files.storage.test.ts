import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalStorageDriver, createR2StorageDriver, newStorageKey } from './files.storage.js';

const ACCESS_KEY_ID = 'leaky-access-key-id';
const SECRET_ACCESS_KEY = 'leaky-secret-access-key';
const BUCKET = 'private-bucket-name';

/**
 * An S3 endpoint that refuses every request the way AWS does, echoing the access key id back in
 * the error body. The SDK copies such fields onto its exception, where a logger would print them.
 */
describe('r2 driver errors', () => {
  let server: Server;
  let endpoint: string;

  beforeAll(async () => {
    server = createServer((request, response) => {
      request.resume();
      response.writeHead(403, { 'content-type': 'application/xml' });
      response.end(
        `<?xml version="1.0" encoding="UTF-8"?><Error><Code>InvalidAccessKeyId</Code>` +
          `<Message>The key ${ACCESS_KEY_ID} does not exist</Message>` +
          `<AWSAccessKeyId>${ACCESS_KEY_ID}</AWSAccessKeyId><BucketName>${BUCKET}</BucketName>` +
          `<RequestId>1</RequestId></Error>`,
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const driver = () =>
    createR2StorageDriver({
      endpoint,
      accessKeyId: ACCESS_KEY_ID,
      secretAccessKey: SECRET_ACCESS_KEY,
      bucket: BUCKET,
    });

  /** Everything a logger could print about the error: message, stack and own properties. */
  async function serializedFailure(action: () => Promise<unknown>): Promise<string> {
    try {
      await action();
    } catch (error) {
      const err = error as Error;
      return [err.message, err.stack, JSON.stringify(err), JSON.stringify(err.cause ?? null)].join(
        '\n',
      );
    }
    throw new Error('the driver did not fail');
  }

  it.each([
    [
      'put',
      () =>
        driver().put(newStorageKey(), Readable.from(Buffer.from('%PDF-')), {
          contentType: 'application/pdf',
          sizeBytes: 5,
        }),
    ],
    ['get', () => driver().get(newStorageKey())],
    ['delete', () => driver().delete(newStorageKey())],
  ])('a failed %s names the error but carries no key, secret or bucket', async (_op, action) => {
    const text = await serializedFailure(action);

    expect(text).toContain('InvalidAccessKeyId');
    for (const value of [ACCESS_KEY_ID, SECRET_ACCESS_KEY, BUCKET]) {
      expect(text).not.toContain(value);
    }
  });

  it('refuses a key that is not files/<uuid>', async () => {
    await expect(driver().get('../secrets')).rejects.toThrow(/files\/<uuid>/);
  });
});

/** R2 has refused the checksum headers recent AWS SDK versions add on their own (DEV-146). */
describe('r2 driver checksums', () => {
  let server: Server;
  let endpoint: string;
  const seen: { method: string; headers: Record<string, string | string[] | undefined> }[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      seen.push({ method: request.method ?? '', headers: request.headers });
      request.resume();
      request.on('end', () => {
        response.writeHead(200, { 'content-type': 'application/pdf', etag: '"abc"' });
        response.end(request.method === 'GET' ? '%PDF-' : '');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('sends no checksum header on a put or a get, which R2 does not accept', async () => {
    const driver = createR2StorageDriver({
      endpoint,
      accessKeyId: ACCESS_KEY_ID,
      secretAccessKey: SECRET_ACCESS_KEY,
      bucket: BUCKET,
    });
    await driver.put(newStorageKey(), Readable.from(Buffer.from('%PDF-')), {
      contentType: 'application/pdf',
      sizeBytes: 5,
    });
    await driver.get(newStorageKey());
    await driver.delete(newStorageKey());

    expect(seen.map((request) => request.method)).toEqual(['PUT', 'GET', 'DELETE']);
    for (const { headers } of seen) {
      const names = Object.keys(headers).filter(
        (name) =>
          name.startsWith('x-amz-checksum') ||
          name === 'x-amz-sdk-checksum-algorithm' ||
          name === 'x-amz-trailer',
      );
      expect(names).toEqual([]);
    }
  });
});

/** A stored file whose transaction failed is removed again (DEV-229). */
describe('local driver delete', () => {
  it('removes the object, and does nothing for one that is not there', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'escolinha-storage-'));
    try {
      const driver = createLocalStorageDriver(directory);
      const key = newStorageKey();
      await driver.put(key, Readable.from(Buffer.from('%PDF-')), {
        contentType: 'application/pdf',
        sizeBytes: 5,
      });
      expect(await readdir(join(directory, 'files'))).toHaveLength(1);
      await driver.delete(key);
      expect(await readdir(join(directory, 'files'))).toEqual([]);
      await expect(driver.delete(newStorageKey())).resolves.toBeUndefined();
      await expect(driver.delete('../secrets')).rejects.toThrow(/files\/<uuid>/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

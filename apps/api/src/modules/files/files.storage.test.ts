import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createR2StorageDriver, newStorageKey } from './files.storage.js';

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

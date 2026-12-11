import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { AppConfig, R2Config } from '../../config/env.js';

export interface StoredObjectMeta {
  /** The detected MIME type. */
  contentType: string;
  sizeBytes: number;
}

/** Where file bytes live. Keys come from `newStorageKey()`, never from a client. */
export interface StorageDriver {
  /** Recorded in `files.bucket`. */
  readonly bucket: string;
  put(key: string, body: Readable, meta: StoredObjectMeta): Promise<void>;
  get(key: string): Promise<Readable>;
  /** Removes the object; an object that is not there is not an error. */
  delete(key: string): Promise<void>;
}

const KEY_PATTERN = /^files\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A fresh server-generated key: `files/<uuid>` (M4-D5). */
export function newStorageKey(): string {
  return `files/${randomUUID()}`;
}

/** Defence in depth: a driver only ever touches keys of the server's own shape. */
function assertKey(key: string): void {
  if (!KEY_PATTERN.test(key)) throw new Error('Refusing a storage key that is not files/<uuid>');
}

/**
 * A directory on disk, for development and tests only (loadConfig refuses it in staging and
 * production). Writes go to a temporary name and are renamed, so a failed write leaves no object.
 */
export function createLocalStorageDriver(directory: string, bucket = 'local'): StorageDriver {
  const root = resolve(directory);
  const pathFor = (key: string) => {
    assertKey(key);
    return join(root, key);
  };
  return {
    bucket,
    async put(key, body) {
      const target = pathFor(key);
      await mkdir(dirname(target), { recursive: true });
      const partial = `${target}.partial-${randomUUID()}`;
      try {
        await pipeline(body, createWriteStream(partial, { flags: 'wx' }));
        await rename(partial, target);
      } catch (error) {
        await rm(partial, { force: true });
        throw error;
      }
    },
    async get(key) {
      // Open first so a missing object fails here, not halfway through the response.
      const handle = await open(pathFor(key), 'r');
      return handle.createReadStream();
    },
    async delete(key) {
      await rm(pathFor(key), { force: true });
    },
  };
}

/**
 * The SDK's errors can carry request details (the access key id in a signed request, the bucket,
 * R2's raw answer). Only the error's name leaves the driver, so no log line can hold a secret.
 */
class StorageError extends Error {
  constructor(operation: 'put' | 'get' | 'delete', error: unknown) {
    const name = error instanceof Error ? error.name : 'UnknownError';
    super(`Storage ${operation} failed (${name})`);
    this.name = 'StorageError';
  }
}

/** Cloudflare R2 through its S3 API. The bucket is private; nothing here builds a public URL. */
export function createR2StorageDriver(config: R2Config): StorageDriver {
  const client = new S3Client({
    region: 'auto',
    endpoint: config.endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    maxAttempts: 3,
    // R2 refuses the checksums recent SDK versions add on their own (DEV-146).
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return {
    bucket: config.bucket,
    async put(key, body, meta) {
      assertKey(key);
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: config.bucket,
            Key: key,
            Body: body,
            ContentType: meta.contentType,
            ContentLength: meta.sizeBytes,
          }),
        );
      } catch (error) {
        throw new StorageError('put', error);
      }
    },
    async get(key) {
      assertKey(key);
      try {
        const object = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
        if (!(object.Body instanceof Readable)) throw new Error('R2 answered without a body');
        return object.Body;
      } catch (error) {
        throw new StorageError('get', error);
      }
    },
    async delete(key) {
      assertKey(key);
      try {
        await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
      } catch (error) {
        throw new StorageError('delete', error);
      }
    },
  };
}

export function createStorageDriver(
  config: Pick<AppConfig, 'storageDriver' | 'localStorageDir' | 'r2'>,
): StorageDriver {
  if (config.storageDriver === 'local') return createLocalStorageDriver(config.localStorageDir);
  if (config.r2 === null) {
    throw new Error(
      'The r2 driver needs R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_FILES_BUCKET',
    );
  }
  return createR2StorageDriver(config.r2);
}

/** Where the local driver keeps public site images, under the private driver's directory. */
export const LOCAL_PUBLIC_BUCKET = 'local-public';

/**
 * The public site bucket (M9-D8): only re-encoded images, in their own bucket (R2) or their own
 * directory (local), never mixed with private files. Nothing here builds a public URL: the API
 * streams the object through `GET /public/media/:id`.
 */
export function createPublicStorageDriver(
  config: Pick<AppConfig, 'storageDriver' | 'localStorageDir' | 'r2'>,
): StorageDriver {
  if (config.storageDriver === 'local') {
    return createLocalStorageDriver(join(config.localStorageDir, 'public'), LOCAL_PUBLIC_BUCKET);
  }
  if (config.r2 === null) throw new Error('STORAGE_DRIVER is r2 but the R2 settings are missing');
  return createR2StorageDriver({ ...config.r2, bucket: config.r2.publicBucket });
}

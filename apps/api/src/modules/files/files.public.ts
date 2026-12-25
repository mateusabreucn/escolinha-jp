import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { files } from '../../db/schema/index.js';
import { notFound } from '../../http/errors.js';
import {
  createQueue,
  processPublicImage,
  type ProcessedImage,
  type PublicImagePurpose,
} from './files.images.js';
import { findFileById, insertFile, type FileRow, type FilesExecutor } from './files.repository.js';
import { siteImageUnreferenced } from './files.references.js';
import { newStorageKey, type StorageDriver } from './files.storage.js';
import type { PreparedUpload, StoredFile } from './files.service.js';

// The public side of the files module (M9-D8, D9): images that went through `processPublicImage`,
// stored in the public bucket, and the one read that serves them. Like `storeUpload`, nothing here
// checks a permission: the caller does that first.

export interface StorePublicImageOptions {
  /** The user uploading; `null` only for content no user uploaded (the demo seed). */
  uploadedBy: string | null;
  purpose: PublicImagePurpose;
}

/** A processed image already in the public bucket, with no `files` row yet: nothing serves it. */
export interface PublicObject {
  storageKey: string;
  purpose: PublicImagePurpose;
  mimeType: ProcessedImage['mimeType'];
  sizeBytes: number;
  sha256: string;
}

export interface PublicImagesService {
  /**
   * Re-encodes `bytes` (see `processPublicImage`), stores the result in the public bucket under a
   * fresh random key and inserts its `files` row (kind `site_image`, public) with `db`. The
   * original is not kept. Refusals are 400 `file_type_not_allowed`, `file_too_large` and
   * `image_too_small`; nothing is stored then, nor when the insert fails. It waits for its turn
   * and takes seconds: **pass the database, not a transaction** (DEV-359). Only a one-off job with
   * a connection of its own (the demo seed) passes one.
   */
  storePublicImage(
    db: FilesExecutor,
    input: { bytes: Buffer } & StorePublicImageOptions,
  ): Promise<StoredFile>;
  /**
   * Makes the public copy of a **private** image through the same pipeline: an existing private
   * file, by its id, or an upload not stored yet. The source stays as it is. Writes the object and
   * no row (`insertPublicImage`), so it is called outside any transaction. 404 when the source is
   * unknown, already public or its object is gone; 400 when it is not an image the pipeline takes.
   */
  copyToPublic(source: string | PreparedUpload, purpose: PublicImagePurpose): Promise<PublicObject>;
  /**
   * Copies an existing **public** site image into a new public object of its own, through the same
   * pipeline. Used when a whole year of races is copied, so that deleting one race never breaks
   * another. Same rules as `copyToPublic`. 404 when `sourceFileId` is not a public site image or
   * its object is gone.
   */
  copyPublicImage(sourceFileId: string, purpose: PublicImagePurpose): Promise<PublicObject>;
  /**
   * Inserts the `files` row (kind `site_image`, public) of an object already in the public bucket.
   * If the transaction fails, the caller removes the object with `discardPublicUpload`.
   */
  insertPublicImage(
    tx: FilesExecutor,
    object: PublicObject,
    uploadedBy: string | null,
  ): Promise<StoredFile>;
  /** True when `fileId` is a `site_image` in the public bucket, the only kind a site field may use. */
  isPublicImage(executor: Pick<Db, 'select'>, fileId: string): Promise<boolean>;
  /**
   * Deletes the `files` row of a public site image that nothing points to any more and answers its
   * storage key, so the caller can delete the object once its transaction has committed
   * (`discardPublicUpload`). Answers `null` and deletes nothing when the image is unknown, not a
   * public site image, or still used by a setting, a race, a partner or a post copy.
   */
  removePublicImage(tx: Pick<Db, 'delete'>, fileId: string): Promise<{ storageKey: string } | null>;
  /** Removes the object of a public image whose transaction failed after it was stored. */
  discardPublicUpload(stored: Pick<StoredFile, 'storageKey'>): Promise<void>;
  /**
   * Opens a public image for streaming. 404 for an unknown id, any file that is not a public
   * `site_image` in the public bucket, and an object that is gone.
   */
  openPublicImage(fileId: string): Promise<{ row: FileRow; body: Readable }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The largest image a copy reads into memory (the largest private upload limit). A private photo
 * cleaned by `prepareUpload` can be larger than what was received: its row says how large.
 */
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;

const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;

async function readAll(body: Readable, maxBytes: number): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBytes) {
      body.destroy();
      return null;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

/** The local driver fails with ENOENT and the R2 driver with `NoSuchKey` for a missing object. */
function isMissingObject(error: unknown): boolean {
  if ((error as { code?: unknown } | null)?.code === 'ENOENT') return true;
  return error instanceof Error && /NoSuchKey/.test(error.message);
}

export function createPublicImagesService({
  db,
  privateStorage,
  publicStorage,
}: {
  db: Db;
  privateStorage: StorageDriver;
  publicStorage: StorageDriver;
}): PublicImagesService {
  /**
   * One copy at a time reads its source: the ones waiting hold no image in memory, however many
   * there are. Apart from the images' own queue, so a slow bucket never stops the uploads.
   */
  const oneCopyAtATime = createQueue();

  async function putPublicObject(
    bytes: Buffer,
    purpose: PublicImagePurpose,
  ): Promise<PublicObject> {
    const image = await processPublicImage(bytes, purpose);
    const storageKey = newStorageKey();
    await publicStorage.put(storageKey, Readable.from(image.bytes), {
      contentType: image.mimeType,
      sizeBytes: image.bytes.length,
    });
    return {
      storageKey,
      purpose,
      mimeType: image.mimeType,
      sizeBytes: image.bytes.length,
      sha256: createHash('sha256').update(image.bytes).digest('hex'),
    };
  }

  async function insertPublicImage(
    tx: FilesExecutor,
    { storageKey, purpose, mimeType, sizeBytes, sha256 }: PublicObject,
    uploadedBy: string | null,
  ): Promise<StoredFile> {
    const row = await insertFile(tx, {
      storageKey,
      bucket: publicStorage.bucket,
      // The client's file name can name a person or a place: it is not kept.
      originalName: `${purpose}.${EXTENSIONS[mimeType]}`,
      mimeType,
      sizeBytes,
      sha256,
      kind: 'site_image',
      uploadedBy,
      isPublic: true,
    });
    return {
      id: row.id,
      storageKey,
      kind: row.kind,
      originalName: row.originalName,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      sha256,
      uploadedBy: row.uploadedBy,
      createdAt: row.createdAt,
    };
  }

  /** Reads a stored image whole; 404 when the object is gone. */
  async function readObject(
    storage: StorageDriver,
    storageKey: string,
    maxBytes: number,
  ): Promise<Buffer> {
    let body: Readable;
    try {
      body = await storage.get(storageKey);
    } catch (error) {
      if (isMissingObject(error)) throw notFound();
      throw error;
    }
    // Too large to be a photo: the pipeline refuses the empty buffer as "not an image".
    return (await readAll(body, maxBytes)) ?? Buffer.alloc(0);
  }

  /** The row of a public site image in the public bucket, or null. */
  async function findPublicRow(
    executor: Pick<Db, 'select'>,
    fileId: string,
  ): Promise<FileRow | null> {
    const [row] = await executor
      .select()
      .from(files)
      .where(
        and(
          eq(files.id, fileId),
          eq(files.kind, 'site_image'),
          eq(files.isPublic, true),
          eq(files.bucket, publicStorage.bucket),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async function openPublicRow(fileId: string): Promise<FileRow> {
    if (!UUID.test(fileId)) throw notFound();
    const row = await findPublicRow(db, fileId);
    if (!row) throw notFound();
    return row;
  }

  return {
    async storePublicImage(executor, { bytes, purpose, uploadedBy }) {
      const object = await putPublicObject(bytes, purpose);
      try {
        return await insertPublicImage(executor, object, uploadedBy);
      } catch (error) {
        await publicStorage.delete(object.storageKey).catch(() => undefined);
        throw error;
      }
    },

    insertPublicImage,

    async copyToPublic(source, purpose) {
      if (typeof source !== 'string') return putPublicObject(source.bytes, purpose);
      if (!UUID.test(source)) throw notFound();
      const row = await findFileById(db, source);
      if (!row || row.isPublic || row.kind === 'site_image') throw notFound();
      return oneCopyAtATime(async () =>
        putPublicObject(
          await readObject(
            privateStorage,
            row.storageKey,
            Math.max(MAX_SOURCE_BYTES, row.sizeBytes),
          ),
          purpose,
        ),
      );
    },

    async copyPublicImage(sourceFileId, purpose) {
      const { storageKey } = await openPublicRow(sourceFileId);
      return oneCopyAtATime(async () =>
        putPublicObject(await readObject(publicStorage, storageKey, MAX_SOURCE_BYTES), purpose),
      );
    },

    async isPublicImage(executor, fileId) {
      if (!UUID.test(fileId)) return false;
      return (await findPublicRow(executor, fileId)) !== null;
    },

    async removePublicImage(tx, fileId) {
      if (!UUID.test(fileId)) return null;
      const [removed] = await tx
        .delete(files)
        .where(
          and(
            eq(files.id, fileId),
            eq(files.kind, 'site_image'),
            eq(files.isPublic, true),
            eq(files.bucket, publicStorage.bucket),
            ...siteImageUnreferenced(),
          ),
        )
        .returning({ storageKey: files.storageKey });
      return removed ?? null;
    },

    async discardPublicUpload({ storageKey }) {
      await publicStorage.delete(storageKey);
    },

    async openPublicImage(fileId) {
      const row = await openPublicRow(fileId);
      try {
        return { row, body: await publicStorage.get(row.storageKey) };
      } catch (error) {
        if (isMissingObject(error)) throw notFound();
        throw error;
      }
    },
  };
}

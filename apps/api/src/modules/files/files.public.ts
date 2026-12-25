import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { files } from '../../db/schema/index.js';
import { notFound } from '../../http/errors.js';
import { processPublicImage, type PublicImagePurpose } from './files.images.js';
import { findFileById, insertFile, type FileRow, type FilesExecutor } from './files.repository.js';
import { siteImageUnreferenced } from './files.references.js';
import { newStorageKey, type StorageDriver } from './files.storage.js';
import type { StoredFile } from './files.service.js';

// The public side of the files module (M9-D8, D9): images that went through `processPublicImage`,
// stored in the public bucket, and the one read that serves them. Like `storeUpload`, nothing here
// checks a permission: the caller does that first.

export interface StorePublicImageOptions {
  /** The user uploading; `null` only for content no user uploaded (the demo seed). */
  uploadedBy: string | null;
  purpose: PublicImagePurpose;
}

export interface PublicImagesService {
  /**
   * Re-encodes `bytes` (see `processPublicImage`), stores the result in the public bucket under a
   * fresh random key and inserts its `files` row (kind `site_image`, public) with `tx`. The row is
   * inserted before the object is written, as `storeUpload` does. The original is not kept.
   * Refusals are 400 `file_type_not_allowed` and `image_too_small`; nothing is stored then.
   */
  storePublicImage(
    tx: FilesExecutor,
    input: { bytes: Buffer } & StorePublicImageOptions,
  ): Promise<StoredFile>;
  /**
   * Copies an existing **private** image (any private file of an image type) into the public
   * bucket through the same pipeline. The source stays as it is. The source row is read with `tx`,
   * so a file stored earlier in the same transaction can be copied. 404 when `sourceFileId` is
   * unknown or already public; 400 `file_type_not_allowed` when it is not an image.
   */
  copyToPublic(
    tx: FilesExecutor & Pick<Db, 'select'>,
    sourceFileId: string,
    options: StorePublicImageOptions,
  ): Promise<StoredFile>;
  /**
   * Copies an existing **public** site image into a new public image of its own (a new row, a new
   * random object), through the same pipeline. Used when a whole year of races is copied, so that
   * deleting one race never breaks another. The source stays as it is. 404 when `sourceFileId` is
   * not a public site image or its object is gone.
   */
  copyPublicImage(
    tx: FilesExecutor,
    sourceFileId: string,
    options: StorePublicImageOptions,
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
 * cleaned by `storeUpload` can be larger than what was received: its row says how large.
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
  async function storePublicImage(
    tx: FilesExecutor,
    { bytes, purpose, uploadedBy }: { bytes: Buffer } & StorePublicImageOptions,
  ): Promise<StoredFile> {
    const image = await processPublicImage(bytes, purpose);
    const storageKey = newStorageKey();
    const sha256 = createHash('sha256').update(image.bytes).digest('hex');
    const row = await insertFile(tx, {
      storageKey,
      bucket: publicStorage.bucket,
      // The client's file name can name a person or a place: it is not kept.
      originalName: `${purpose}.${EXTENSIONS[image.mimeType]}`,
      mimeType: image.mimeType,
      sizeBytes: image.bytes.length,
      sha256,
      kind: 'site_image',
      uploadedBy,
      isPublic: true,
    });
    await publicStorage.put(storageKey, Readable.from(image.bytes), {
      contentType: image.mimeType,
      sizeBytes: image.bytes.length,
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
    storePublicImage,

    async copyToPublic(tx, sourceFileId, options) {
      if (!UUID.test(sourceFileId)) throw notFound();
      const source = await findFileById(tx, sourceFileId);
      if (!source || source.isPublic || source.kind === 'site_image') throw notFound();
      let body: Readable;
      try {
        body = await privateStorage.get(source.storageKey);
      } catch (error) {
        if (isMissingObject(error)) throw notFound();
        throw error;
      }
      const bytes = await readAll(body, Math.max(MAX_SOURCE_BYTES, source.sizeBytes));
      // Too large to be a photo: the pipeline would refuse it, so refuse it as "not an image".
      return storePublicImage(tx, { bytes: bytes ?? Buffer.alloc(0), ...options });
    },

    async copyPublicImage(tx, sourceFileId, options) {
      const source = await openPublicRow(sourceFileId);
      let body: Readable;
      try {
        body = await publicStorage.get(source.storageKey);
      } catch (error) {
        if (isMissingObject(error)) throw notFound();
        throw error;
      }
      const bytes = await readAll(body, MAX_SOURCE_BYTES);
      return storePublicImage(tx, { bytes: bytes ?? Buffer.alloc(0), ...options });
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

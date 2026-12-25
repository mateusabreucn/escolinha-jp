import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { fileTypeFromBuffer } from 'file-type';
import type { Db } from '../../db/client.js';
import { HttpError, notFound } from '../../http/errors.js';
import { findFileById, insertFile, type FileRow, type FilesExecutor } from './files.repository.js';
import { processPrivateImage } from './files.images.js';
import {
  imageHandling,
  isAllowedType,
  ruleFor,
  storedName,
  tooLargeMessage,
  typeNotAllowedMessage,
  type FileKind,
  type KindRule,
} from './files.rules.js';
import { newStorageKey, type StorageDriver } from './files.storage.js';

/**
 * One uploaded file as `@fastify/multipart` hands it over (`await request.file()`). Only the
 * stream and the name are read; the client's declared MIME type is ignored on purpose.
 */
export interface UploadedFile {
  file: Readable & { truncated?: boolean };
  filename: string;
}

export interface StoreUploadOptions {
  kind: FileKind;
  /** The user uploading. `null` only for `enrollment_document` (anonymous public form, M4-D3). */
  uploadedBy: string | null;
}

export interface StoredFile {
  id: string;
  /** Internal: lets `discardUpload` remove the object. Never sent to a client. */
  storageKey: string;
  kind: FileKind;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  uploadedBy: string | null;
  createdAt: Date;
}

export interface OpenedFile {
  row: FileRow;
  body: Readable;
}

export interface FilesService {
  storeUpload(
    tx: FilesExecutor,
    file: UploadedFile,
    options: StoreUploadOptions,
  ): Promise<StoredFile>;
  /** Loads the row and opens the object. 404 when the id is unknown. No permission check. */
  openFile(fileId: string): Promise<OpenedFile>;
  /**
   * Removes the object of an upload whose transaction rolled back (its row went with it), so no
   * unreferenced copy of the file stays in the bucket.
   */
  discardUpload(stored: Pick<StoredFile, 'storageKey'>): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fileTooLarge = (rule: KindRule) =>
  new HttpError(400, 'file_too_large', tooLargeMessage(rule));
const fileTypeNotAllowed = (rule: KindRule) =>
  new HttpError(400, 'file_type_not_allowed', typeNotAllowedMessage(rule));

/** Reads the stream into memory, refusing as soon as it passes `maxBytes`. */
async function readWithinLimit(file: UploadedFile['file'], rule: KindRule): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of file as AsyncIterable<Buffer>) {
    size += chunk.length;
    // Leaving the loop destroys the stream: the rest of the file is never read.
    if (size > rule.maxBytes) throw fileTooLarge(rule);
    chunks.push(chunk);
  }
  // The multipart parser stops a file at its own cap (just above the largest kind limit).
  if (file.truncated) throw fileTooLarge(rule);
  return Buffer.concat(chunks, size);
}

/**
 * Files module (M4-4). Has no route of its own (M4-D4): every caller checks `can()` for its own
 * resource first, then calls these.
 */
export function createFilesService({
  db,
  storage,
}: {
  db: Db;
  storage: StorageDriver;
}): FilesService {
  return {
    /**
     * Validates and stores one upload, then inserts its `files` row with `tx`. The size limit is
     * enforced while streaming; the type comes from the content; the key is generated here. On a
     * refusal (400 `file_too_large` or `file_type_not_allowed`) nothing is stored. The bytes are
     * held in memory (at most 10 MB) until they pass every check, so a refused file never reaches
     * the bucket. An image of a `clean` kind (`imageHandling`) is stored re-encoded, without
     * metadata, and may take more bytes than were received; every other file is stored as
     * received. The row describes the stored bytes. It is inserted before the object is written:
     * if the write fails, the error rolls the caller's transaction back. If the caller's
     * transaction fails after this returns, the object stays in the bucket, unreferenced and never
     * served, unless the caller passes the result to `discardUpload` after the rollback.
     */
    async storeUpload(tx, file, { kind, uploadedBy }) {
      const rule = ruleFor(kind);
      if (kind === 'site_image') {
        // Public images are re-encoded and go to the public bucket (`storePublicImage`).
        file.file.resume();
        throw new Error('storeUpload never stores a site_image: use storePublicImage');
      }
      if (uploadedBy === null && kind !== 'enrollment_document') {
        file.file.resume();
        throw new Error(
          `storeUpload needs an uploader for ${kind} (only enrollment_document may be anonymous)`,
        );
      }

      const received = await readWithinLimit(file.file, rule);
      const detected = await fileTypeFromBuffer(received);
      if (!isAllowedType(rule, detected?.mime)) throw fileTypeNotAllowed(rule);
      const { bytes, mimeType } =
        imageHandling(kind) === 'clean' && detected.mime !== 'application/pdf'
          ? await processPrivateImage(received, kind)
          : { bytes: received, mimeType: detected.mime };
      const sha256 = createHash('sha256').update(bytes).digest('hex');

      const storageKey = newStorageKey();
      const row = await insertFile(tx, {
        storageKey,
        bucket: storage.bucket,
        originalName: storedName(file.filename),
        mimeType,
        sizeBytes: bytes.length,
        sha256,
        kind,
        uploadedBy,
        isPublic: false,
      });
      await storage.put(storageKey, Readable.from(bytes), {
        contentType: mimeType,
        sizeBytes: bytes.length,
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
    },

    async discardUpload({ storageKey }) {
      await storage.delete(storageKey);
    },

    async openFile(fileId) {
      if (!UUID.test(fileId)) throw notFound();
      const row = await findFileById(db, fileId);
      // Public images live in another bucket and are served by `/public/media/:id` only.
      if (!row || row.isPublic || row.kind === 'site_image') throw notFound();
      return { row, body: await storage.get(row.storageKey) };
    },
  };
}

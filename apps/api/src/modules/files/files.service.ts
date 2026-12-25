import { createHash, randomUUID } from 'node:crypto';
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
  type AllowedType,
  type CleanKind,
  type FileKind,
  type KindRule,
  type OriginalKind,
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
  kind: OriginalKind;
  /** The user uploading. `null` only for `enrollment_document` (anonymous public form, M4-D3). */
  uploadedBy: string | null;
}

/** One file already read from the request into memory. */
export interface ReceivedFile {
  filename: string;
  bytes: Buffer;
}

/**
 * A file of a `CleanKind` that passed every check, its image already re-encoded. Only
 * `prepareUpload` makes one: the class is not exported and `storePrepared` checks it, so no caller
 * can store an image of such a kind as it was received.
 */
class CheckedUpload {
  /** The id its `files` row will have, known before the transaction that inserts it. */
  readonly fileId: string = randomUUID();
  readonly #checked = true;

  constructor(
    readonly kind: CleanKind,
    readonly filename: string,
    readonly bytes: Buffer,
    readonly mimeType: AllowedType,
  ) {}

  static isChecked(upload: unknown): upload is CheckedUpload {
    return typeof upload === 'object' && upload !== null && #checked in upload;
  }
}
export type PreparedUpload = CheckedUpload;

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
  /**
   * Checks one received file of a kind whose images are cleaned (`imageHandling`), and re-encodes
   * it when it is an image. **Call it outside any transaction**, after the permission check: it
   * waits for its turn and then takes seconds of CPU. Refuses with 400 `file_too_large` (bytes or
   * pixels) or `file_type_not_allowed`. Stores nothing.
   */
  prepareUpload(file: ReceivedFile, kind: CleanKind): Promise<PreparedUpload>;
  /**
   * Stores what `prepareUpload` made and inserts its `files` row with `tx`, as `storeUpload` does.
   * The caller checks the permission and the state again in the same transaction, since both may
   * have changed while the image waited, and calls `discardUpload` when the transaction fails.
   */
  storePrepared(tx: FilesExecutor, upload: PreparedUpload, uploadedBy: string): Promise<StoredFile>;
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
  /** The row is inserted before the object is written: a failed write rolls the row back. */
  async function store(
    tx: FilesExecutor,
    file: {
      id?: string;
      kind: FileKind;
      filename: string;
      bytes: Buffer;
      mimeType: AllowedType;
      uploadedBy: string | null;
    },
  ): Promise<StoredFile> {
    const { bytes, mimeType } = file;
    const storageKey = newStorageKey();
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const row = await insertFile(tx, {
      ...(file.id === undefined ? {} : { id: file.id }),
      storageKey,
      bucket: storage.bucket,
      originalName: storedName(file.filename),
      mimeType,
      sizeBytes: bytes.length,
      sha256,
      kind: file.kind,
      uploadedBy: file.uploadedBy,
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
  }

  return {
    /**
     * Validates and stores one upload as received, then inserts its `files` row with `tx`. The
     * size limit is enforced while streaming; the type comes from the content; the key is
     * generated here. On a refusal (400 `file_too_large` or `file_type_not_allowed`) nothing is
     * stored. The bytes are held in memory (at most 10 MB) until they pass every check, so a
     * refused file never reaches the bucket. Only for kinds that keep the received bytes: a kind
     * whose images are cleaned is refused here, before anything is read, and goes through
     * `prepareUpload` and `storePrepared`. If the caller's transaction fails after this returns,
     * the object stays in the bucket, unreferenced and never served, unless the caller passes the
     * result to `discardUpload` after the rollback.
     */
    async storeUpload(tx, file, options) {
      // Wider than its type: a caller that got past the compiler is refused below.
      const kind = options.kind as FileKind;
      const { uploadedBy } = options;
      const rule = ruleFor(kind);
      if (kind === 'site_image') {
        // Public images are re-encoded and go to the public bucket (`storePublicImage`).
        file.file.resume();
        throw new Error('storeUpload never stores a site_image: use storePublicImage');
      }
      if (imageHandling(kind) === 'clean') {
        file.file.resume();
        throw new Error(`storeUpload never stores a ${kind}: use prepareUpload and storePrepared`);
      }
      if (uploadedBy === null && kind !== 'enrollment_document') {
        file.file.resume();
        throw new Error(
          `storeUpload needs an uploader for ${kind} (only enrollment_document may be anonymous)`,
        );
      }

      const bytes = await readWithinLimit(file.file, rule);
      const detected = await fileTypeFromBuffer(bytes);
      if (!isAllowedType(rule, detected?.mime)) throw fileTypeNotAllowed(rule);
      return store(tx, {
        kind,
        filename: file.filename,
        bytes,
        mimeType: detected.mime,
        uploadedBy,
      });
    },

    async prepareUpload({ filename, bytes }, kind) {
      if (imageHandling(kind) !== 'clean' || (kind as FileKind) === 'site_image') {
        throw new Error(`prepareUpload never takes a ${kind}: use storeUpload or storePublicImage`);
      }
      const rule = ruleFor(kind);
      if (bytes.length > rule.maxBytes) throw fileTooLarge(rule);
      const detected = await fileTypeFromBuffer(bytes);
      if (!isAllowedType(rule, detected?.mime)) throw fileTypeNotAllowed(rule);
      if (detected.mime === 'application/pdf') {
        return new CheckedUpload(kind, filename, bytes, detected.mime);
      }
      const image = await processPrivateImage(bytes, kind);
      return new CheckedUpload(kind, filename, image.bytes, image.mimeType);
    },

    async storePrepared(tx, upload, uploadedBy) {
      if (!CheckedUpload.isChecked(upload)) {
        throw new Error('storePrepared only stores what prepareUpload made');
      }
      if (!uploadedBy) throw new Error(`storePrepared needs an uploader for ${upload.kind}`);
      const { fileId: id, kind, filename, bytes, mimeType } = upload;
      return store(tx, { id, kind, filename, bytes, mimeType, uploadedBy });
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

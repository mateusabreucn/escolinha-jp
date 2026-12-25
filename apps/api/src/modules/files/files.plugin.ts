import multipart from '@fastify/multipart';
import type { FastifyReply } from 'fastify';
import fp from 'fastify-plugin';
import type { AppConfig } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import type { FilesExecutor } from './files.repository.js';
import { contentDisposition, MAX_UPLOAD_BYTES } from './files.rules.js';
import {
  createFilesService,
  type FilesService,
  type StoredFile,
  type StoreUploadOptions,
  type UploadedFile,
} from './files.service.js';
import { createPublicImagesService, type PublicImagesService } from './files.public.js';
import {
  createPublicStorageDriver,
  createStorageDriver,
  type StorageDriver,
} from './files.storage.js';

/** What other modules call, after their own `can()` check (M4-D4). */
export interface FilesApi {
  storeUpload(
    tx: FilesExecutor,
    file: UploadedFile,
    options: StoreUploadOptions,
  ): Promise<StoredFile>;
  /**
   * Checks and re-encodes an upload of a kind whose images are cleaned, **outside any
   * transaction**; `storePrepared` then stores it inside one, where the caller checks the
   * permission and the state again.
   */
  prepareUpload: FilesService['prepareUpload'];
  storePrepared: FilesService['storePrepared'];
  /**
   * Removes the stored object of an upload whose transaction failed after it was stored
   * (the `files` row rolled back with it). Call it only after the rollback.
   */
  discardUpload(stored: Pick<StoredFile, 'storageKey'>): Promise<void>;
  /**
   * Streams the file to `reply` inline (it opens in the browser), with its stored (detected) type,
   * `nosniff`, `Cache-Control: private, no-store` and `FILE_CSP` as its only CSP. **No permission check**: the caller must
   * have checked the caller may see this file before calling it. 404 for an unknown id. The panel
   * links to the caller's route with a plain same-site URL, so the session cookie is sent.
   */
  sendFile(reply: FastifyReply, fileId: string): Promise<FastifyReply>;
  /**
   * Re-encodes an image without any metadata and stores it in the **public** bucket (M9-D8), then
   * inserts its `files` row (kind `site_image`). Pass the database, not a transaction. 400
   * `file_type_not_allowed`, `file_too_large` or `image_too_small` on a refusal. No permission
   * check.
   */
  storePublicImage: PublicImagesService['storePublicImage'];
  /**
   * Copies a private image into the public bucket through the same pipeline (the public copy of a
   * post image), outside any transaction: `withMadeCopies` calls it, `insertPublicImage` adds the
   * row. The source is untouched. 404 for an unknown or already public source, 400 when it is not
   * an image.
   */
  copyToPublic: PublicImagesService['copyToPublic'];
  /**
   * Copies a public site image into a new public object of its own, used when a year of races is
   * copied. Outside any transaction, like `copyToPublic`. The source is untouched. 404 when it is
   * not a public site image.
   */
  copyPublicImage: PublicImagesService['copyPublicImage'];
  /** Inserts, with `tx`, the row of an object that a copy put in the public bucket. */
  insertPublicImage: PublicImagesService['insertPublicImage'];
  /** True when the file is a `site_image` in the public bucket: the only kind a site field may use. */
  isPublicImage: PublicImagesService['isPublicImage'];
  /**
   * Deletes the row of a public image that nothing references and answers its storage key (null
   * when it is still in use or is not a public image). The caller removes the object after the
   * transaction commits, with `discardPublicUpload`.
   */
  removePublicImage: PublicImagesService['removePublicImage'];
  /** Removes a public object that no row points to: its transaction failed or deleted the row. */
  discardPublicUpload: PublicImagesService['discardPublicUpload'];
  /**
   * Streams a public image: `Cache-Control: public, max-age=31536000, immutable` and `nosniff`.
   * 404 for anything that is not a public `site_image` in the public bucket. **For the public
   * media route only**: private files never pass through here.
   */
  sendPublicImage(reply: FastifyReply, fileId: string): Promise<FastifyReply>;
}

declare module 'fastify' {
  interface FastifyInstance {
    files: FilesApi;
  }
}

/**
 * The only CSP a stored file is served with (Mateus, 2026-11-28). It replaces the API's helmet
 * policy on this response (the value given to `writeHead` wins over helmet's earlier
 * `setHeader`), so the browser gets one policy: nothing loads but same-origin images and inline
 * styles (what the PDF viewers need), and no other site may frame the file.
 */
export const FILE_CSP =
  "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'";

export interface FilesPluginOptions {
  db: Db;
  config: Pick<AppConfig, 'storageDriver' | 'localStorageDir' | 'r2'>;
  /** Tests may inject a driver; otherwise it comes from the config. */
  storage?: StorageDriver | undefined;
  /** Tests may inject the public bucket's driver too. */
  publicStorage?: StorageDriver | undefined;
}

/**
 * Registers multipart parsing and decorates `app.files`. The parser's own file cap sits one byte
 * above the largest kind limit, so `storeUpload` always sees the excess and answers
 * `file_too_large` with its kind's limit.
 */
export const filesPlugin = fp<FilesPluginOptions>(
  async (app, { db, config, storage, publicStorage }) => {
    await app.register(multipart, {
      limits: { fileSize: MAX_UPLOAD_BYTES + 1, files: 6, fields: 20, parts: 30 },
    });
    const privateStorage = storage ?? createStorageDriver(config);
    const service = createFilesService({ db, storage: privateStorage });
    const publicImages = createPublicImagesService({
      db,
      privateStorage,
      publicStorage: publicStorage ?? createPublicStorageDriver(config),
    });

    app.decorate('files', {
      storeUpload: (tx, file, options) => service.storeUpload(tx, file, options),
      prepareUpload: (file, kind) => service.prepareUpload(file, kind),
      storePrepared: (tx, upload, uploadedBy) => service.storePrepared(tx, upload, uploadedBy),
      discardUpload: (stored) => service.discardUpload(stored),
      storePublicImage: (executor, input) => publicImages.storePublicImage(executor, input),
      copyToPublic: (source, purpose) => publicImages.copyToPublic(source, purpose),
      copyPublicImage: (sourceFileId, purpose) =>
        publicImages.copyPublicImage(sourceFileId, purpose),
      insertPublicImage: (tx, object, uploadedBy) =>
        publicImages.insertPublicImage(tx, object, uploadedBy),
      isPublicImage: (executor, fileId) => publicImages.isPublicImage(executor, fileId),
      removePublicImage: (tx, fileId) => publicImages.removePublicImage(tx, fileId),
      discardPublicUpload: (stored) => publicImages.discardPublicUpload(stored),
      async sendPublicImage(reply, fileId) {
        const { row, body } = await publicImages.openPublicImage(fileId);
        return (
          reply
            .header('Content-Type', row.mimeType)
            .header('Content-Length', String(row.sizeBytes))
            .header('X-Content-Type-Options', 'nosniff')
            .header('Cache-Control', 'public, max-age=31536000, immutable')
            // The site may show the image from another origin; helmet's default would block it.
            .header('Cross-Origin-Resource-Policy', 'cross-origin')
            .header('Content-Security-Policy', FILE_CSP)
            .send(body)
        );
      },
      async sendFile(reply, fileId) {
        const { row, body } = await service.openFile(fileId);
        return reply
          .header('Content-Type', row.mimeType)
          .header('Content-Length', String(row.sizeBytes))
          .header('Content-Disposition', contentDisposition(row.originalName, row.mimeType))
          .header('X-Content-Type-Options', 'nosniff')
          .header('Cache-Control', 'private, no-store')
          .header('Content-Security-Policy', FILE_CSP)
          .send(body);
      },
    } satisfies FilesApi);
  },
  { name: 'files' },
);

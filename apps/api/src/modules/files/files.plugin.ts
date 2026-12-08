import multipart from '@fastify/multipart';
import type { FastifyReply } from 'fastify';
import fp from 'fastify-plugin';
import type { AppConfig } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import type { FilesExecutor } from './files.repository.js';
import { contentDisposition, MAX_UPLOAD_BYTES } from './files.rules.js';
import {
  createFilesService,
  type StoredFile,
  type StoreUploadOptions,
  type UploadedFile,
} from './files.service.js';
import { createStorageDriver, type StorageDriver } from './files.storage.js';

/** What other modules call, after their own `can()` check (M4-D4). */
export interface FilesApi {
  storeUpload(
    tx: FilesExecutor,
    file: UploadedFile,
    options: StoreUploadOptions,
  ): Promise<StoredFile>;
  /**
   * Removes the stored object of an upload whose transaction failed after `storeUpload` returned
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
}

/**
 * Registers multipart parsing and decorates `app.files`. The parser's own file cap sits one byte
 * above the largest kind limit, so `storeUpload` always sees the excess and answers
 * `file_too_large` with its kind's limit.
 */
export const filesPlugin = fp<FilesPluginOptions>(
  async (app, { db, config, storage }) => {
    await app.register(multipart, {
      limits: { fileSize: MAX_UPLOAD_BYTES + 1, files: 6, fields: 20, parts: 30 },
    });
    const service = createFilesService({ db, storage: storage ?? createStorageDriver(config) });

    app.decorate('files', {
      storeUpload: (tx, file, options) => service.storeUpload(tx, file, options),
      discardUpload: (stored) => service.discardUpload(stored),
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

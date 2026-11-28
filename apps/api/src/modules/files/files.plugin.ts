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

export interface SendFileOptions {
  /**
   * Always `Content-Disposition: attachment`, images included. Without it a PDF (or any non-image)
   * is an attachment and an image is inline. Enrollment documents should pass it (M4-D3).
   */
  forceAttachment?: boolean;
}

/** What other modules call, after their own `can()` check (M4-D4). */
export interface FilesApi {
  storeUpload(
    tx: FilesExecutor,
    file: UploadedFile,
    options: StoreUploadOptions,
  ): Promise<StoredFile>;
  /**
   * Streams the file to `reply` with its stored (detected) type. **No permission check**: the
   * caller must have checked the caller may see this file before calling it. 404 for an unknown id.
   */
  sendFile(reply: FastifyReply, fileId: string, options?: SendFileOptions): Promise<FastifyReply>;
}

declare module 'fastify' {
  interface FastifyInstance {
    files: FilesApi;
  }
}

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
      async sendFile(reply, fileId, options = {}) {
        const { row, body } = await service.openFile(fileId);
        const disposition =
          options.forceAttachment === true || !row.mimeType.startsWith('image/')
            ? 'attachment'
            : 'inline';
        return reply
          .header('Content-Type', row.mimeType)
          .header('Content-Length', String(row.sizeBytes))
          .header(
            'Content-Disposition',
            contentDisposition(disposition, row.originalName, row.mimeType),
          )
          .header('X-Content-Type-Options', 'nosniff')
          .header('Cache-Control', 'private, no-store')
          .send(body);
      },
    } satisfies FilesApi);
  },
  { name: 'files' },
);

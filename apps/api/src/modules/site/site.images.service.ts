import { can, type Actor } from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden, rateLimited } from '../../http/errors.js';
import type { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import type { FilesApi } from '../files/files.plugin.js';
import type { SiteImageUpload } from './site.images.upload.js';
import type { SiteImageResponse } from './site.schemas.js';

export interface SiteImagesDeps {
  db: Db;
  files: FilesApi;
  imageSlots: SubmissionSlots;
}

/** The address the site shows a public image from (M9-D9). */
export const publicMediaUrl = (fileId: string) => `/api/public/media/${fileId}`;

/**
 * `POST /site/images` (M9-2, M9-D8, M9-D13): management and admin only, checked before the body is
 * read. Takes an upload slot (429 `rate_limited` when all are taken), reads the upload, then
 * re-encodes it and stores it in the public bucket. A refusal stores nothing and writes nothing.
 */
export async function uploadSiteImage(
  deps: SiteImagesDeps,
  actor: Actor,
  readUpload: () => Promise<SiteImageUpload>,
): Promise<SiteImageResponse> {
  if (!can(actor, 'site.manage')) throw forbidden();
  if (!deps.imageSlots.tryAcquire()) throw rateLimited();
  try {
    // One insert and no transaction: neither a slow upload nor an image waiting for its turn holds
    // a database connection. The slot stays held until the end, so peak memory stays bounded.
    const upload = await readUpload();
    const stored = await deps.files.storePublicImage(deps.db, {
      bytes: upload.bytes,
      purpose: upload.purpose,
      uploadedBy: actor.userId,
    });
    return { fileId: stored.id, url: publicMediaUrl(stored.id) };
  } finally {
    deps.imageSlots.release();
  }
}

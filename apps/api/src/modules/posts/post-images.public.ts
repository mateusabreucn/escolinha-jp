import { HttpError } from '../../http/errors.js';
import type { DbTransaction } from '../auth/auth.repository.js';
import type { FilesApi } from '../files/files.plugin.js';
import { findPostImageCopies, setPostImagePublicFileId } from './post-images.repository.js';

// The public copy of post images (M9-D10). While a post is public, each of its images has a
// metadata-free copy in the public bucket (`post_images.public_file_id`), made through the M9-D8
// pipeline; the moment the post stops being public, is deleted, or loses an image, the copy's row
// goes in the same transaction and its object right after the commit. Only the public read API
// shows the copies; the panel keeps using the private originals.

export interface PublicCopyLog {
  warn(data: object, message: string): void;
}

export interface PublicCopyDeps {
  files: Pick<FilesApi, 'copyToPublic' | 'removePublicImage' | 'discardPublicUpload'>;
  log: PublicCopyLog;
}

export interface PublicCopies {
  /**
   * Makes the copies match `isPublic`: copies every image that has none when the post is public,
   * and removes every copy when it is not. The caller holds the post's row lock.
   */
  sync(tx: DbTransaction, postId: string, isPublic: boolean, uploadedBy: string): Promise<void>;
  /** Removes one copy whose `post_images` row is already gone (an image removed from the post). */
  remove(tx: DbTransaction, publicFileId: string | null): Promise<void>;
}

/** A copy the pipeline refuses (too small, unreadable, object gone) is skipped, not fatal. */
const isRefusal = (error: unknown) =>
  error instanceof HttpError && (error.statusCode === 400 || error.statusCode === 404);

/**
 * Runs `work` (which opens the post's transaction) with a `PublicCopies` bound to it. Objects
 * written for copies are removed if `work` fails, since their rows rolled back; objects of removed
 * copies are deleted only after `work` succeeded, since a rollback brings their rows back.
 */
export async function withPublicCopies<T>(
  deps: PublicCopyDeps,
  work: (copies: PublicCopies) => Promise<T>,
): Promise<T> {
  const created: { storageKey: string }[] = [];
  const removed: { storageKey: string }[] = [];

  async function removeCopy(tx: DbTransaction, publicFileId: string): Promise<void> {
    const gone = await deps.files.removePublicImage(tx, publicFileId);
    if (gone) removed.push(gone);
  }

  const copies: PublicCopies = {
    async sync(tx, postId, isPublic, uploadedBy) {
      for (const image of await findPostImageCopies(tx, postId)) {
        if (isPublic && image.publicFileId === null) {
          let copy;
          try {
            copy = await deps.files.copyToPublic(tx, image.fileId, { purpose: 'post', uploadedBy });
          } catch (error) {
            if (!isRefusal(error)) throw error;
            // The image stays off the public site; the next edit of the post tries again.
            deps.log.warn({ postId }, 'post image has no public copy');
            continue;
          }
          created.push(copy);
          await setPostImagePublicFileId(tx, image.id, copy.id);
        } else if (!isPublic && image.publicFileId !== null) {
          await setPostImagePublicFileId(tx, image.id, null);
          await removeCopy(tx, image.publicFileId);
        }
      }
    },
    async remove(tx, publicFileId) {
      if (publicFileId !== null) await removeCopy(tx, publicFileId);
    },
  };

  let result: T;
  try {
    result = await work(copies);
  } catch (error) {
    await deleteObjects(deps, created);
    throw error;
  }
  await deleteObjects(deps, removed);
  return result;
}

/** A failed delete leaves an object with no row: the media route already answers 404 for it. */
async function deleteObjects(deps: PublicCopyDeps, objects: { storageKey: string }[]) {
  for (const object of objects) {
    try {
      await deps.files.discardPublicUpload(object);
    } catch {
      deps.log.warn({}, 'public copy object could not be deleted');
    }
  }
}

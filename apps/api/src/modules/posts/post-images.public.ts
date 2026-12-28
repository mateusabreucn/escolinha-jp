import { HttpError } from '../../http/errors.js';
import type { DbTransaction } from '../auth/auth.repository.js';
import { withMadeCopies, type CopyRequest } from '../files/files.copies.js';
import type { FilesApi } from '../files/files.plugin.js';
import type { PreparedUpload } from '../files/files.service.js';
import { findPostImageCopies, setPostImagePublicFileId } from './post-images.repository.js';

// The public copy of post images (M9-D10). While a post is public, each of its images has a
// copy in the public bucket (`post_images.public_file_id`), made through the M9-D8
// pipeline; the moment the post stops being public, is deleted, or loses an image, the copy's row
// goes in the same transaction and its object right after the commit. Only the public read API
// shows the copies; the panel keeps using the private images.

export interface PublicCopyLog {
  warn(data: object, message: string): void;
}

export interface PublicCopyDeps {
  files: Pick<
    FilesApi,
    'copyToPublic' | 'insertPublicImage' | 'removePublicImage' | 'discardPublicUpload'
  >;
  log: PublicCopyLog;
}

export interface PublicCopies {
  /**
   * Rolls the transaction back unless every image of a public post has its copy made (see
   * `withMadeCopies`), the new image `added` included. Called before anything is stored.
   */
  prepare(tx: DbTransaction, postId: string, added: PreparedUpload): Promise<void>;
  /**
   * Makes the copies match `isPublic`: links a copy to every image that has none when the post is
   * public, and removes every copy when it is not. The caller holds the post's row lock. Rolls
   * back like `prepare` while a copy is missing.
   */
  sync(tx: DbTransaction, postId: string, isPublic: boolean, uploadedBy: string): Promise<void>;
  /** Removes one copy whose `post_images` row is already gone (an image removed from the post). */
  remove(tx: DbTransaction, publicFileId: string | null): Promise<void>;
}

/** A copy the pipeline refuses (too small, unreadable, object gone) is skipped, not fatal. */
const isRefusal = (error: unknown) =>
  error instanceof HttpError && (error.statusCode === 400 || error.statusCode === 404);

const requestFor = (fileId: string): CopyRequest => ({ key: fileId, sourceFileId: fileId });

/**
 * Runs `work` (which opens the post's transaction) with a `PublicCopies` bound to it. `work` runs
 * again, from its first check, after copies were made outside the transaction (DEV-359), so it
 * must do nothing outside it. Objects written for copies are removed if `work` fails, since their
 * rows rolled back; objects of removed copies are deleted only after `work` succeeded, since a
 * rollback brings their rows back.
 *
 * `added` is an image being uploaded, not stored yet: its copy is made from memory.
 */
export async function withPublicCopies<T>(
  deps: PublicCopyDeps,
  work: (copies: PublicCopies) => Promise<T>,
  added?: PreparedUpload,
): Promise<T> {
  let removed: { storageKey: string }[] = [];

  const result = await withMadeCopies<T>(
    {
      async make(fileId) {
        try {
          return await deps.files.copyToPublic(added?.fileId === fileId ? added : fileId, 'post');
        } catch (error) {
          if (!isRefusal(error)) throw error;
          return null;
        }
      },
      discard: (objects) => deleteObjects(deps, objects),
    },
    (made) => {
      removed = [];

      async function removeCopy(tx: DbTransaction, publicFileId: string): Promise<void> {
        const gone = await deps.files.removePublicImage(tx, publicFileId);
        if (gone) removed.push(gone);
      }

      return work({
        async prepare(tx, postId, upload) {
          const missing = (await findPostImageCopies(tx, postId)).filter(
            (image) => image.publicFileId === null,
          );
          made.need([...missing.map((image) => image.fileId), upload.fileId].map(requestFor));
        },
        async sync(tx, postId, isPublic, uploadedBy) {
          const images = await findPostImageCopies(tx, postId);
          if (!isPublic) {
            for (const { id, publicFileId } of images) {
              if (publicFileId === null) continue;
              await setPostImagePublicFileId(tx, id, null);
              await removeCopy(tx, publicFileId);
            }
            return;
          }
          const missing = images.filter((image) => image.publicFileId === null);
          made.need(missing.map((image) => requestFor(image.fileId)));
          for (const image of missing) {
            const object = made.take(image.fileId);
            if (object === null) {
              // The image stays off the public site; the next edit of the post tries again.
              deps.log.warn({ postId }, 'post image has no public copy');
              continue;
            }
            const copy = await deps.files.insertPublicImage(tx, object, uploadedBy);
            await setPostImagePublicFileId(tx, image.id, copy.id);
          }
        },
        async remove(tx, publicFileId) {
          if (publicFileId !== null) await removeCopy(tx, publicFileId);
        },
      });
    },
  );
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

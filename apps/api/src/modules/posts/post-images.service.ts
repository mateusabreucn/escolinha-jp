import {
  POST_MAX_IMAGES,
  can,
  feedErrorLabels,
  toFeedActor,
  type Actor,
  type PostRef,
} from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound, rateLimited } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { ReloadActor } from '../auth/auth.plugin.js';
import type { DbTransaction } from '../auth/auth.repository.js';
import type { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import type { FilesApi } from '../files/files.plugin.js';
import type { StoredFile } from '../files/files.service.js';
import type { SiteRevalidator } from '../site/revalidate.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  deletePostImageAndCompact,
  findPostImage,
  findPostImagesForPost,
  insertPostImageAt,
} from './post-images.repository.js';
import { withPublicCopies, type PublicCopies, type PublicCopyLog } from './post-images.public.js';
import type { PostImageUpload } from './post-images.upload.js';
import {
  findReachablePostById,
  findTargetsForPosts,
  loadActorFeedScope,
  lockReachablePostById,
  updatePost,
} from './posts.repository.js';
import type { PostImageItem } from './posts.schemas.js';
import { postNotFound, toPostTarget } from './posts.service.js';

export interface PostImagesDeps {
  db: Db;
  files: FilesApi;
  imageSlots: SubmissionSlots;
  now: () => Date;
  log: PublicCopyLog;
  siteRevalidator: SiteRevalidator;
}

const ENTITY = 'post';

const postImageNotFound = () =>
  notFound('post_image_not_found', 'Imagem da publicação não encontrada.');

function remapFilesUploadError(error: unknown): never {
  if (error instanceof HttpError) {
    if (error.code === 'file_type_not_allowed') {
      throw new HttpError(415, error.code, error.message);
    }
    if (error.code === 'file_too_large') {
      throw new HttpError(413, error.code, error.message);
    }
  }
  throw error;
}

/**
 * The post of an image about to be added, locked: the caller as they are now (session, roles,
 * groups), their access to the post as it is now, and room for one more image.
 */
async function lockPostForImage(tx: DbTransaction, reloadActor: ReloadActor, postId: string) {
  const actor = await reloadActor(tx);
  const scope = await loadActorFeedScope(tx, actor);
  const row = await lockReachablePostById(tx, toFeedActor(actor, scope), postId);
  if (!row) throw postNotFound();
  const targetRows = await findTargetsForPosts(tx, [row.id]);
  const postRef: PostRef = {
    postId: row.id,
    authorUserId: row.authorUserId,
    deletedAt: row.deletedAt,
    targets: targetRows.map(toPostTarget),
    scope,
  };
  if (!can(actor, 'posts.read', postRef)) throw postNotFound();
  if (!can(actor, 'postImages.upload', postRef)) throw forbidden();

  const existing = await findPostImagesForPost(tx, row.id);
  if (existing.length >= POST_MAX_IMAGES) {
    throw new HttpError(409, 'too_many_images', feedErrorLabels.too_many_images);
  }
  return { actor, row, existing };
}

/** Reads and processes the image, whose received bytes are let go when this returns. */
async function prepareImage(
  deps: PostImagesDeps,
  postId: string,
  readUpload: () => Promise<PostImageUpload>,
  reloadActor: ReloadActor,
) {
  const { caption, position, ...file } = await readUpload();
  // Before any work on the image: a full or deleted post costs nothing.
  await deps.db.transaction((tx) => lockPostForImage(tx, reloadActor, postId));
  const prepared = await deps.files.prepareUpload(file, 'post_image').catch(remapFilesUploadError);
  return { prepared, caption, position };
}

/**
 * `PUT /posts/:id/images` (M8-D6, §4.1, §5): verifies audience and `postImages.upload` before
 * reading the multipart body, acquires a concurrency slot, checks everything on the locked post
 * (`lockPostForImage`, 409 `too_many_images` on the seventh image), and only then processes the
 * file via `files` (JPEG/PNG/WebP by content, 5 MB; 413/415 on refusal). The image waits and is
 * processed outside any transaction (DEV-359); the one that stores it runs `lockPostForImage`
 * again, links the `post_images` row and its public copy when the post is public (M9-D10), and
 * audits `post.update` (no post body).
 */
export async function uploadPostImage(
  deps: PostImagesDeps,
  actor: Actor,
  postId: string,
  readUpload: () => Promise<PostImageUpload>,
  reloadActor: ReloadActor,
  meta: RequestMeta,
): Promise<PostImageItem> {
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);

  const preRow = await findReachablePostById(deps.db, feedActor, postId);
  if (!preRow) throw postNotFound();
  const preTargets = await findTargetsForPosts(deps.db, [preRow.id]);
  const preRef: PostRef = {
    postId: preRow.id,
    authorUserId: preRow.authorUserId,
    deletedAt: preRow.deletedAt,
    targets: preTargets.map(toPostTarget),
    scope,
  };
  if (!can(actor, 'posts.read', preRef)) throw postNotFound();
  if (!can(actor, 'postImages.upload', preRef)) throw forbidden();

  if (!deps.imageSlots.tryAcquire()) throw rateLimited();
  let stored: StoredFile | undefined;
  try {
    // The slot stays held until the storage write and the transaction finish, so peak memory
    // stays bounded.
    const { prepared, caption, position } = await prepareImage(
      deps,
      postId,
      readUpload,
      reloadActor,
    );

    let isPublicPost = false;
    const work = (copies: PublicCopies) =>
      deps.db.transaction(async (tx) => {
        const { actor, row, existing } = await lockPostForImage(tx, reloadActor, postId);
        // M9-D10: an image added to a public post gets its public copy at once.
        if (row.isPublic) await copies.prepare(tx, row.id, prepared);
        stored = await deps.files.storePrepared(tx, prepared, actor.userId);

        const targetPosition =
          position === undefined ? existing.length : Math.min(position, existing.length);

        await insertPostImageAt(tx, {
          postId: row.id,
          fileId: stored.id,
          position: targetPosition,
          caption,
        });
        if (row.isPublic) await copies.sync(tx, row.id, true, actor.userId);
        isPublicPost = row.isPublic;

        const now = deps.now();
        await updatePost(tx, row.id, { editedAt: now, updatedAt: now });

        await recordAudit(tx, {
          actor,
          action: 'post.update',
          entity: ENTITY,
          entityId: row.id,
          before: { title: row.title, imageCount: existing.length },
          after: {
            title: row.title,
            imageCount: existing.length + 1,
            addedImageFileId: stored.id,
            position: targetPosition,
          },
          keyFields: ['title'],
          ip: meta.ip,
        });

        return {
          fileId: stored.id,
          position: targetPosition,
          caption,
        };
      });
    const item = await withPublicCopies(deps, work, prepared);
    if (isPublicPost) deps.siteRevalidator.notify();
    return item;
  } catch (error) {
    if (stored !== undefined) {
      await deps.files.discardUpload(stored).catch(() => undefined);
    }
    throw error;
  } finally {
    deps.imageSlots.release();
  }
}

/**
 * `DELETE /posts/:id/images/:fileId` (M8-D6, §4.1, §5): unlinks the image from the post, compacts
 * remaining positions to `0..n-1`, leaves the `files` row in place and audits `post.update`.
 */
export async function removePostImage(
  deps: PostImagesDeps,
  actor: Actor,
  postId: string,
  fileId: string,
  meta: RequestMeta,
): Promise<void> {
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);

  let isPublicPost = false;
  await withPublicCopies(deps, (copies) =>
    deps.db.transaction(async (tx) => {
      const row = await lockReachablePostById(tx, feedActor, postId);
      if (!row) throw postNotFound();

      const targetRows = await findTargetsForPosts(tx, [row.id]);
      const postRef: PostRef = {
        postId: row.id,
        authorUserId: row.authorUserId,
        deletedAt: row.deletedAt,
        targets: targetRows.map(toPostTarget),
        scope,
      };
      if (!can(actor, 'posts.read', postRef)) throw postNotFound();
      if (!can(actor, 'postImages.remove', postRef)) throw forbidden();

      const existing = await findPostImagesForPost(tx, row.id);
      const removed = await deletePostImageAndCompact(tx, row.id, fileId);
      if (!removed) throw postImageNotFound();
      // M9-D10: the removed image's public copy goes with it.
      await copies.remove(tx, removed.publicFileId);
      isPublicPost = row.isPublic;

      const now = deps.now();
      await updatePost(tx, row.id, { editedAt: now, updatedAt: now });

      await recordAudit(tx, {
        actor,
        action: 'post.update',
        entity: ENTITY,
        entityId: row.id,
        before: { title: row.title, imageCount: existing.length, removedImageFileId: fileId },
        after: { title: row.title, imageCount: existing.length - 1 },
        keyFields: ['title'],
        ip: meta.ip,
      });
    }),
  );
  if (isPublicPost) deps.siteRevalidator.notify();
}

/**
 * `GET /posts/:id/images/:fileId` (M8-D6, §4.1, §5): verifies the caller reaches the non-deleted
 * post (`postReachesSql` + `postImages.read`) and that `fileId` belongs to `:id` (404 otherwise).
 */
export async function postImageFileId(
  deps: PostImagesDeps,
  actor: Actor,
  postId: string,
  fileId: string,
): Promise<string> {
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);
  const row = await findReachablePostById(deps.db, feedActor, postId);
  if (!row) throw postNotFound();

  const targetRows = await findTargetsForPosts(deps.db, [row.id]);
  const postRef: PostRef = {
    postId: row.id,
    authorUserId: row.authorUserId,
    deletedAt: row.deletedAt,
    targets: targetRows.map(toPostTarget),
    scope,
  };
  if (!can(actor, 'postImages.read', postRef)) throw postNotFound();

  const image = await findPostImage(deps.db, row.id, fileId);
  if (!image) throw postImageNotFound();
  return image.fileId;
}

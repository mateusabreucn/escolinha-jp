import {
  can,
  feedErrorLabels,
  toFeedActor,
  type Actor,
  type PostCommentBody,
  type PostCommentRef,
  type PostRef,
} from '@escolinha/shared';
import { z } from 'zod';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  deletePostLike,
  findPostCommentById,
  insertPostComment,
  insertPostLike,
  listPostComments,
  lockPostCommentById,
  shareLockReachablePostById,
  softDeletePostComment,
  updatePostCommentBody,
  type PostCommentCursor,
  type PostCommentRow,
} from './post-comments.repository.js';
import {
  findReachablePostById,
  findTargetsForPosts,
  loadActorFeedScope,
} from './posts.repository.js';
import type {
  PostComment,
  PostCommentsListQuery,
  PostCommentsListResponse,
} from './posts.schemas.js';
import { postNotFound, toPostTarget, type PostsDeps } from './posts.service.js';

const COMMENT_ENTITY = 'post_comment';
const COMMENTS_PAGE_SIZE = 50;

const commentNotFound = () => notFound('comment_not_found', 'Comentário não encontrado.');

const commentCursorSchema = z.object({
  createdAt: z.iso.datetime(),
  id: z.uuid(),
});

function encodeCommentCursor(row: PostCommentRow): string {
  const payload: PostCommentCursor = {
    createdAt: row.createdAtCursor,
    id: row.id,
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCommentCursor(raw: string): PostCommentCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    const result = commentCursorSchema.safeParse(parsed);
    if (!result.success) {
      throw new HttpError(400, 'validation_failed', 'Cursor de paginação inválido.');
    }
    return result.data;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'validation_failed', 'Cursor de paginação inválido.');
  }
}

function toCommentRef(postRef: PostRef, row: PostCommentRow): PostCommentRef {
  return {
    ...postRef,
    comment: {
      commentId: row.id,
      authorUserId: row.authorUserId,
      deleted: row.deletedAt !== null,
    },
  };
}

function toCommentView(actor: Actor, postRef: PostRef, row: PostCommentRow): PostComment {
  const commentRef = toCommentRef(postRef, row);
  const deleted = row.deletedAt !== null;
  return {
    id: row.id,
    author: { userId: row.authorUserId, name: row.authorName },
    body: deleted ? null : row.body,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    canEdit: can(actor, 'postComments.update', commentRef),
    canDelete: can(actor, 'postComments.delete', commentRef),
  };
}

/**
 * `PUT /posts/:id/like` and `DELETE /posts/:id/like` (M8-D9).
 * Idempotent; outside the audience or on a deleted post answers 404. Not audited (M8-D15).
 */
export async function setPostLike(
  deps: PostsDeps,
  actor: Actor,
  postId: string,
  liked: boolean,
): Promise<void> {
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);
  const now = deps.now();

  await deps.db.transaction(async (tx) => {
    const row = await shareLockReachablePostById(tx, feedActor, postId);
    if (!row) throw postNotFound();

    const targetRows = await findTargetsForPosts(tx, [row.id]);
    const postRef: PostRef = {
      postId: row.id,
      authorUserId: row.authorUserId,
      deletedAt: row.deletedAt,
      targets: targetRows.map(toPostTarget),
      scope,
    };
    if (!can(actor, 'postLikes.set', postRef)) throw postNotFound();

    if (liked) {
      await insertPostLike(tx, row.id, actor.userId, now);
    } else {
      await deletePostLike(tx, row.id, actor.userId);
    }
  });
}

/**
 * `GET /posts/:id/comments?cursor=` (M8-D10, M8-D24): oldest first, 50 per page, with author name.
 * Remains readable when comments are closed; answers 404 outside the audience or on a deleted post.
 */
export async function listPostCommentsAs(
  deps: PostsDeps,
  actor: Actor,
  postId: string,
  query: PostCommentsListQuery,
): Promise<PostCommentsListResponse> {
  const cursor = query.cursor !== undefined ? decodeCommentCursor(query.cursor) : undefined;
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
  if (!can(actor, 'postComments.read', postRef)) throw postNotFound();

  const rows = await listPostComments(deps.db, row.id, {
    cursor,
    limit: COMMENTS_PAGE_SIZE + 1,
  });

  const hasMore = rows.length > COMMENTS_PAGE_SIZE;
  const pageRows = hasMore ? rows.slice(0, COMMENTS_PAGE_SIZE) : rows;
  const lastRow = pageRows[pageRows.length - 1];

  return {
    items: pageRows.map((comment) => toCommentView(actor, postRef, comment)),
    nextCursor: hasMore && lastRow ? encodeCommentCursor(lastRow) : null,
  };
}

/**
 * `POST /posts/:id/comments` (M8-D10): plain text 1–2000 chars.
 * Answers 404 outside the audience or on a deleted post, and 409 `comments_closed` when closed.
 * Not audited (M8-D15).
 */
export async function createPostCommentAs(
  deps: PostsDeps,
  actor: Actor,
  postId: string,
  input: PostCommentBody,
): Promise<PostComment> {
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);
  const now = deps.now();

  return deps.db.transaction(async (tx) => {
    const row = await shareLockReachablePostById(tx, feedActor, postId);
    if (!row) throw postNotFound();

    const targetRows = await findTargetsForPosts(tx, [row.id]);
    const postRef: PostRef = {
      postId: row.id,
      authorUserId: row.authorUserId,
      deletedAt: row.deletedAt,
      targets: targetRows.map(toPostTarget),
      scope,
    };
    if (!can(actor, 'postComments.read', postRef)) throw postNotFound();
    if (!can(actor, 'postComments.create', { ...postRef, commentsOpen: row.commentsOpen })) {
      if (!row.commentsOpen) {
        throw new HttpError(409, 'comments_closed', feedErrorLabels.comments_closed);
      }
      throw postNotFound();
    }

    const commentId = await insertPostComment(tx, {
      postId: row.id,
      authorUserId: actor.userId,
      body: input.body,
      createdAt: now,
    });
    const created = await findPostCommentById(tx, row.id, commentId);
    if (!created) throw new Error('post_comment insert not visible in its own transaction');
    return toCommentView(actor, postRef, created);
  });
}

/**
 * `PATCH /posts/:id/comments/:commentId` (M8-D10, M8-D15): author only (403 `comment_not_author`),
 * 409 `comment_deleted` when already deleted. Sets `editedAt` and writes `post_comment.update`
 * with the previous text in the same transaction.
 */
export async function updatePostCommentAs(
  deps: PostsDeps,
  actor: Actor,
  postId: string,
  commentId: string,
  input: PostCommentBody,
  meta: RequestMeta,
): Promise<PostComment> {
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);
  const now = deps.now();

  return deps.db.transaction(async (tx) => {
    const row = await shareLockReachablePostById(tx, feedActor, postId);
    if (!row) throw postNotFound();

    const targetRows = await findTargetsForPosts(tx, [row.id]);
    const postRef: PostRef = {
      postId: row.id,
      authorUserId: row.authorUserId,
      deletedAt: row.deletedAt,
      targets: targetRows.map(toPostTarget),
      scope,
    };
    if (!can(actor, 'postComments.read', postRef)) throw postNotFound();

    const comment = await lockPostCommentById(tx, row.id, commentId);
    if (!comment) throw commentNotFound();

    const commentRef = toCommentRef(postRef, comment);
    if (!can(actor, 'postComments.update', commentRef)) {
      if (comment.deletedAt !== null) {
        throw new HttpError(409, 'comment_deleted', feedErrorLabels.comment_deleted);
      }
      throw forbidden('comment_not_author', feedErrorLabels.comment_not_author);
    }

    if (comment.body !== input.body) {
      await updatePostCommentBody(tx, comment.id, input.body, now);
      await recordAudit(tx, {
        actor,
        action: 'post_comment.update',
        entity: COMMENT_ENTITY,
        entityId: comment.id,
        before: { body: comment.body },
        after: { body: input.body },
        ip: meta.ip,
      });
    }

    const updated = await findPostCommentById(tx, row.id, comment.id);
    if (!updated) throw new Error('post_comment vanished during its own edit');
    return toCommentView(actor, postRef, updated);
  });
}

/**
 * `DELETE /posts/:id/comments/:commentId` (M8-D10, M8-D15): author (even when comments are closed)
 * or management/admin; others answer 403 `comment_not_author`. Blanks `body` in the row, sets
 * `deletedAt`/`deletedBy`, and writes `post_comment.delete` with the previous text in the same
 * transaction.
 */
export async function deletePostCommentAs(
  deps: PostsDeps,
  actor: Actor,
  postId: string,
  commentId: string,
  meta: RequestMeta,
): Promise<PostComment> {
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);
  const now = deps.now();

  return deps.db.transaction(async (tx) => {
    const row = await shareLockReachablePostById(tx, feedActor, postId);
    if (!row) throw postNotFound();

    const targetRows = await findTargetsForPosts(tx, [row.id]);
    const postRef: PostRef = {
      postId: row.id,
      authorUserId: row.authorUserId,
      deletedAt: row.deletedAt,
      targets: targetRows.map(toPostTarget),
      scope,
    };
    if (!can(actor, 'postComments.read', postRef)) throw postNotFound();

    const comment = await lockPostCommentById(tx, row.id, commentId);
    if (!comment) throw commentNotFound();

    const commentRef = toCommentRef(postRef, comment);
    if (!can(actor, 'postComments.delete', commentRef)) {
      if (comment.deletedAt !== null) {
        throw new HttpError(409, 'comment_deleted', feedErrorLabels.comment_deleted);
      }
      throw forbidden('comment_not_author', feedErrorLabels.comment_not_author);
    }

    await softDeletePostComment(tx, comment.id, actor.userId, now);
    await recordAudit(tx, {
      actor,
      action: 'post_comment.delete',
      entity: COMMENT_ENTITY,
      entityId: comment.id,
      before: { body: comment.body },
      after: { body: null },
      ip: meta.ip,
    });

    const deleted = await findPostCommentById(tx, row.id, comment.id);
    if (!deleted) throw new Error('post_comment vanished during its own delete');
    return toCommentView(actor, postRef, deleted);
  });
}

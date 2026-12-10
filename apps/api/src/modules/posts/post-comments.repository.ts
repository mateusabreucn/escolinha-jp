import type { FeedActor } from '@escolinha/shared';
import { and, asc, eq, or, sql, type SQL } from 'drizzle-orm';
import { people, postComments, postLikes, posts, users } from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import { findReachablePostById, postReachesSql, type PostRow } from './posts.repository.js';

export interface PostCommentCursor {
  createdAt: string;
  id: string;
}

export interface PostCommentRow {
  id: string;
  postId: string;
  authorUserId: string;
  authorName: string;
  body: string;
  createdAt: Date;
  editedAt: Date | null;
  deletedAt: Date | null;
  deletedBy: string | null;
  createdAtCursor: string;
}

const commentSelectFields = {
  id: postComments.id,
  postId: postComments.postId,
  authorUserId: postComments.authorUserId,
  authorName: people.fullName,
  body: postComments.body,
  createdAt: postComments.createdAt,
  editedAt: postComments.editedAt,
  deletedAt: postComments.deletedAt,
  deletedBy: postComments.deletedBy,
  createdAtCursor: sql<string>`to_char(${postComments.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
};

/**
 * Share-locks a reachable, non-deleted post so concurrent likes and comments do not race a soft
 * delete or comments-open toggle (which lock `FOR UPDATE`), without serialising readers/likers
 * against each other.
 */
export async function shareLockReachablePostById(
  tx: DbTransaction,
  feedActor: FeedActor,
  postId: string,
): Promise<PostRow | undefined> {
  const [locked] = await tx
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.id, postId), postReachesSql(feedActor)))
    .for('share');
  if (!locked) return undefined;
  return findReachablePostById(tx, feedActor, postId);
}

export async function insertPostLike(
  tx: DbTransaction,
  postId: string,
  userId: string,
  createdAt: Date,
): Promise<void> {
  await tx.insert(postLikes).values({ postId, userId, createdAt }).onConflictDoNothing();
}

export async function deletePostLike(
  tx: DbTransaction,
  postId: string,
  userId: string,
): Promise<void> {
  await tx.delete(postLikes).where(and(eq(postLikes.postId, postId), eq(postLikes.userId, userId)));
}

function commentCursorCondition(cursor: PostCommentCursor): SQL {
  return or(
    sql`${postComments.createdAt} > ${cursor.createdAt}::timestamptz`,
    and(
      sql`${postComments.createdAt} = ${cursor.createdAt}::timestamptz`,
      sql`${postComments.id} > ${cursor.id}::uuid`,
    ),
  )!;
}

export async function listPostComments(
  db: DbExecutor,
  postId: string,
  options: { cursor?: PostCommentCursor | undefined; limit: number },
): Promise<PostCommentRow[]> {
  const conditions: SQL[] = [eq(postComments.postId, postId)];
  if (options.cursor !== undefined) {
    conditions.push(commentCursorCondition(options.cursor));
  }

  return db
    .select(commentSelectFields)
    .from(postComments)
    .innerJoin(users, eq(users.id, postComments.authorUserId))
    .innerJoin(people, eq(people.id, users.personId))
    .where(and(...conditions))
    .orderBy(asc(postComments.createdAt), asc(postComments.id))
    .limit(options.limit);
}

export async function findPostCommentById(
  db: DbExecutor,
  postId: string,
  commentId: string,
): Promise<PostCommentRow | undefined> {
  const [row] = await db
    .select(commentSelectFields)
    .from(postComments)
    .innerJoin(users, eq(users.id, postComments.authorUserId))
    .innerJoin(people, eq(people.id, users.personId))
    .where(and(eq(postComments.id, commentId), eq(postComments.postId, postId)));
  return row;
}

export async function lockPostCommentById(
  tx: DbTransaction,
  postId: string,
  commentId: string,
): Promise<PostCommentRow | undefined> {
  const [locked] = await tx
    .select({ id: postComments.id })
    .from(postComments)
    .where(and(eq(postComments.id, commentId), eq(postComments.postId, postId)))
    .for('update');
  if (!locked) return undefined;
  return findPostCommentById(tx, postId, commentId);
}

export async function insertPostComment(
  tx: DbTransaction,
  values: { postId: string; authorUserId: string; body: string; createdAt: Date },
): Promise<string> {
  const [row] = await tx.insert(postComments).values(values).returning({ id: postComments.id });
  if (!row) throw new Error('post_comments insert returned no row');
  return row.id;
}

export async function updatePostCommentBody(
  tx: DbTransaction,
  commentId: string,
  body: string,
  editedAt: Date,
): Promise<void> {
  await tx.update(postComments).set({ body, editedAt }).where(eq(postComments.id, commentId));
}

export async function softDeletePostComment(
  tx: DbTransaction,
  commentId: string,
  deletedBy: string,
  deletedAt: Date,
): Promise<void> {
  await tx
    .update(postComments)
    .set({ body: '', deletedAt, deletedBy })
    .where(eq(postComments.id, commentId));
}

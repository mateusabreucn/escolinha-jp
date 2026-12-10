import { and, asc, eq, gte, sql } from 'drizzle-orm';
import { postImages } from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import type { PostImageRow } from './posts.repository.js';

/** Temporary offset used when shifting positions to avoid intermediate unique constraint hits. */
const POSITION_SHIFT_OFFSET = 1000;

export async function findPostImagesForPost(
  db: DbExecutor,
  postId: string,
): Promise<PostImageRow[]> {
  return db
    .select({
      postId: postImages.postId,
      fileId: postImages.fileId,
      position: postImages.position,
      caption: postImages.caption,
    })
    .from(postImages)
    .where(eq(postImages.postId, postId))
    .orderBy(asc(postImages.position));
}

export async function findPostImage(
  db: DbExecutor,
  postId: string,
  fileId: string,
): Promise<PostImageRow | undefined> {
  const [row] = await db
    .select({
      postId: postImages.postId,
      fileId: postImages.fileId,
      position: postImages.position,
      caption: postImages.caption,
    })
    .from(postImages)
    .where(and(eq(postImages.postId, postId), eq(postImages.fileId, fileId)));
  return row;
}

/**
 * Inserts a new `post_images` row at `position`, shifting any existing rows at `>= position` up by
 * 1 without colliding with the non-deferrable `unique (post_id, position)` index.
 * Caller must hold a `FOR UPDATE` lock on the parent `posts` row.
 */
export async function insertPostImageAt(
  tx: DbTransaction,
  input: { postId: string; fileId: string; position: number; caption: string | null },
): Promise<void> {
  await tx
    .update(postImages)
    .set({ position: sql`${postImages.position} + ${POSITION_SHIFT_OFFSET}` })
    .where(and(eq(postImages.postId, input.postId), gte(postImages.position, input.position)));

  await tx
    .update(postImages)
    .set({ position: sql`${postImages.position} - ${POSITION_SHIFT_OFFSET - 1}` })
    .where(
      and(eq(postImages.postId, input.postId), gte(postImages.position, POSITION_SHIFT_OFFSET)),
    );

  await tx.insert(postImages).values({
    postId: input.postId,
    fileId: input.fileId,
    position: input.position,
    caption: input.caption,
  });
}

/**
 * Unlinks one image from a post and compacts the remaining rows to contiguous `0..n-1` positions
 * without violating `unique (post_id, position)`. The underlying `files` row stays untouched
 * (M8-D6). Caller must hold a `FOR UPDATE` lock on the parent `posts` row.
 */
export async function deletePostImageAndCompact(
  tx: DbTransaction,
  postId: string,
  fileId: string,
): Promise<boolean> {
  const deleted = await tx
    .delete(postImages)
    .where(and(eq(postImages.postId, postId), eq(postImages.fileId, fileId)))
    .returning({ id: postImages.id });

  if (deleted.length === 0) return false;

  const remaining = await tx
    .select({ id: postImages.id, position: postImages.position })
    .from(postImages)
    .where(eq(postImages.postId, postId))
    .orderBy(asc(postImages.position));

  const needsCompact = remaining.some((row, index) => row.position !== index);
  if (!needsCompact) return true;

  await tx
    .update(postImages)
    .set({ position: sql`${postImages.position} + ${POSITION_SHIFT_OFFSET}` })
    .where(eq(postImages.postId, postId));

  for (let index = 0; index < remaining.length; index++) {
    const row = remaining[index]!;
    await tx.update(postImages).set({ position: index }).where(eq(postImages.id, row.id));
  }

  return true;
}

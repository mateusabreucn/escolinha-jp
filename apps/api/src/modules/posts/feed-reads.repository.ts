import type { FeedActor } from '@escolinha/shared';
import { and, asc, count, desc, eq, gt, gte, isNotNull, ne, or, sql } from 'drizzle-orm';
import { feedReads, people, posts, users } from '../../db/schema/index.js';
import type { DbExecutor } from '../auth/auth.repository.js';
import { postReachesSql, postSelectFields, type PostRow } from './posts.repository.js';

/**
 * Counts non-deleted posts the caller reaches, not authored by the caller, published after the
 * given boundary (`>` when a `feed_reads` row exists; `>=` for the 14-day fallback, M8-D12).
 */
export async function countUnreadPosts(
  db: DbExecutor,
  feedActor: FeedActor,
  options: { since: Date; strictlyAfter: boolean },
): Promise<number> {
  const timeCondition = options.strictlyAfter
    ? gt(posts.createdAt, options.since)
    : gte(posts.createdAt, options.since);

  const [row] = await db
    .select({ total: count() })
    .from(posts)
    .where(and(postReachesSql(feedActor), ne(posts.authorUserId, feedActor.userId), timeCondition));

  return row?.total ?? 0;
}

/** Upserts the caller's single `feed_reads.seen_at` timestamp (M8-D12). */
export async function upsertFeedRead(db: DbExecutor, userId: string, seenAt: Date): Promise<void> {
  await db.insert(feedReads).values({ userId, seenAt }).onConflictDoUpdate({
    target: feedReads.userId,
    set: { seenAt },
  });
}

/**
 * Lists up to `limit` reachable non-deleted posts that are pinned or marked important and were
 * published on or after `since`, ordered pinned newest-first then publication time newest-first
 * (M8-D13).
 */
export async function listHighlightPosts(
  db: DbExecutor,
  feedActor: FeedActor,
  since: Date,
  limit: number,
): Promise<PostRow[]> {
  return db
    .select(postSelectFields)
    .from(posts)
    .innerJoin(users, eq(users.id, posts.authorUserId))
    .innerJoin(people, eq(people.id, users.personId))
    .where(
      and(
        postReachesSql(feedActor),
        or(isNotNull(posts.pinnedAt), eq(posts.important, true)),
        gte(posts.createdAt, since),
      ),
    )
    .orderBy(sql`${posts.pinnedAt} desc nulls last`, desc(posts.createdAt), asc(posts.id))
    .limit(limit);
}

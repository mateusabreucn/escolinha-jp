import { can, toFeedActor, type Actor } from '@escolinha/shared';
import { forbidden } from '../../http/errors.js';
import { countUnreadPosts, listHighlightPosts, upsertFeedRead } from './feed-reads.repository.js';
import { findFeedReadSeenAt, loadActorFeedScope } from './posts.repository.js';
import type { PostHighlightsResponse, PostUnreadCountResponse } from './posts.schemas.js';
import { buildPostListItems, type PostsDeps } from './posts.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Unread fallback window when a user has never opened the Mural (M8-D12). */
const UNREAD_FALLBACK_DAYS = 14;
/** Highlight recency window and maximum number of items returned (M8-D13). */
const HIGHLIGHTS_WINDOW_DAYS = 30;
const HIGHLIGHTS_LIMIT = 3;

export async function getUnreadCount(
  deps: PostsDeps,
  actor: Actor,
): Promise<PostUnreadCountResponse> {
  if (!can(actor, 'posts.unreadCount')) throw forbidden();
  const [scope, seenAt] = await Promise.all([
    loadActorFeedScope(deps.db, actor),
    findFeedReadSeenAt(deps.db, actor.userId),
  ]);
  const feedActor = toFeedActor(actor, scope);
  const now = deps.now();

  const since = seenAt ?? new Date(now.getTime() - UNREAD_FALLBACK_DAYS * DAY_MS);
  const count = await countUnreadPosts(deps.db, feedActor, {
    since,
    strictlyAfter: seenAt !== null,
  });

  return { count };
}

export async function markFeedSeen(deps: PostsDeps, actor: Actor): Promise<void> {
  if (!can(actor, 'posts.markSeen')) throw forbidden();
  // M8-D12 / M8-D15: records only `seen_at` per user; no per-post receipt and no audit log row.
  await upsertFeedRead(deps.db, actor.userId, deps.now());
}

export async function listHighlights(
  deps: PostsDeps,
  actor: Actor,
): Promise<PostHighlightsResponse> {
  if (!can(actor, 'posts.highlights')) throw forbidden();
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);
  const now = deps.now();
  const since = new Date(now.getTime() - HIGHLIGHTS_WINDOW_DAYS * DAY_MS);

  const rows = await listHighlightPosts(deps.db, feedActor, since, HIGHLIGHTS_LIMIT);
  const items = await buildPostListItems(deps.db, actor, rows, now);
  return { items };
}

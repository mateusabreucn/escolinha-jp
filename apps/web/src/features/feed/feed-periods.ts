import type { PostListItem } from '@escolinha/api-client';
import { currentIsoWeek, localDay } from '@escolinha/shared';
import type { FeedPeriod } from './labels';

const FOURTEEN_DAYS_MS = 14 * 86_400_000;
const PERIOD_ORDER: readonly FeedPeriod[] = ['today', 'this_week', 'this_month', 'older'];

/**
 * Classifies a post's publication time into a Rio Verde calendar period (M8-D13):
 * "Hoje", "Esta semana", "Este mês" or "Mais antigos".
 */
export function classifyPostPeriod(createdAt: string, now: Date = new Date()): FeedPeriod {
  const created = new Date(createdAt);
  const postDay = localDay(created);
  const today = localDay(now);

  if (postDay >= today) return 'today';
  if (currentIsoWeek(created) === currentIsoWeek(now)) return 'this_week';
  if (postDay.slice(0, 7) === today.slice(0, 7)) return 'this_month';
  return 'older';
}

/**
 * Whether a post carries the "Novo" mark (M8-D12):
 * not authored by the caller, and published after `seenAt` (or in the last 14 days if `seenAt` is null).
 */
export function isPostNew(
  post: Pick<PostListItem, 'createdAt' | 'author'>,
  seenAt: string | null,
  currentUserId: string | null,
  now: Date = new Date(),
): boolean {
  if (currentUserId !== null && post.author.userId === currentUserId) return false;
  const createdMs = Date.parse(post.createdAt);
  if (Number.isNaN(createdMs)) return false;

  if (seenAt !== null) {
    const seenMs = Date.parse(seenAt);
    return !Number.isNaN(seenMs) && createdMs > seenMs;
  }
  return createdMs >= now.getTime() - FOURTEEN_DAYS_MS;
}

export interface PeriodSection {
  period: FeedPeriod;
  items: PostListItem[];
}

/** Splits pinned posts from unpinned posts grouped by Rio Verde period, preserving API order. */
export function groupPosts(
  items: readonly PostListItem[],
  now: Date = new Date(),
): { pinned: PostListItem[]; sections: PeriodSection[] } {
  const pinned: PostListItem[] = [];
  const buckets: Record<FeedPeriod, PostListItem[]> = {
    today: [],
    this_week: [],
    this_month: [],
    older: [],
  };

  for (const item of items) {
    if (item.pinnedAt !== null) {
      pinned.push(item);
    } else {
      buckets[classifyPostPeriod(item.createdAt, now)].push(item);
    }
  }

  const sections = PERIOD_ORDER.filter((period) => buckets[period].length > 0).map((period) => ({
    period,
    items: buckets[period],
  }));

  return { pinned, sections };
}

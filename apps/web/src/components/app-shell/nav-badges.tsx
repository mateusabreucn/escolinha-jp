import { createContext } from 'react';
import { NewsBadge, newCommentsLabel } from '@/components/news-badge';
import { pendingJustificationsLabel } from '@/features/attendance/report-labels';
import { authorizationsToReviewLabel } from '@/features/events/labels';
import { unreadPostsLabel } from '@/features/feed/labels';
import { lowStockBadgeLabel } from '@/features/inventory/labels';
import type { NavBadge, NavItem } from './nav-items';

/** What each kind of badge counts, and how a screen reader says it. */
export interface NavCounts {
  unreadComments: number;
  /** The week "Minha semana" opens on: the first one with news, none for the current week. */
  firstNewsWeek: string | null;
  pendingJustifications: number;
  authorizationsToReview: number;
  unreadPosts: number;
  lowStock: number;
}

/** The counts `AppShell` asked for once, for the screens that repeat the menu (the home). */
export const NavCountsContext = createContext<NavCounts>({
  unreadComments: 0,
  firstNewsWeek: null,
  pendingJustifications: 0,
  authorizationsToReview: 0,
  unreadPosts: 0,
  lowStock: 0,
});

const badgeLabels: Record<NavBadge, (count: number) => string> = {
  unreadComments: newCommentsLabel,
  pendingJustifications: pendingJustificationsLabel,
  authorizationsToReview: authorizationsToReviewLabel,
  unreadPosts: unreadPostsLabel,
  lowStock: lowStockBadgeLabel,
};

/** Where an entry leads: "Minha semana" with news opens on the week of the first of them. */
export function hrefOf({ to, badge }: NavItem, counts: NavCounts) {
  const week = counts.firstNewsWeek;
  return badge === 'unreadComments' && counts.unreadComments > 0 && week !== null
    ? `${to}?week=${week}`
    : to;
}

/** The count of the badges of `kinds`, added up, with every non-zero one named. */
export function CountBadge({
  kinds,
  counts,
  className,
}: {
  kinds: readonly NavBadge[];
  counts: NavCounts;
  className?: string;
}) {
  const named = kinds.filter((kind) => counts[kind] > 0);
  return (
    <NewsBadge
      count={named.reduce((sum, kind) => sum + counts[kind], 0)}
      label={named.map((kind) => badgeLabels[kind](counts[kind])).join(', ')}
      className={className}
    />
  );
}

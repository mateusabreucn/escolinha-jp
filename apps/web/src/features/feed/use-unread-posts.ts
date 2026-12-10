import { getApiPostsUnreadCountOptions } from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';

/**
 * Unread Mural posts count for the nav badge (M8-D12, M5-D22 pattern).
 * Zero, with no request, when no user is signed in.
 */
export function useUnreadPosts(actor: Actor | null): number {
  const query = useQuery({
    ...getApiPostsUnreadCountOptions(),
    enabled: can(actor, 'posts.unreadCount'),
    retry: false,
    // The panel is left open on a phone: coming back to it asks again.
    refetchOnWindowFocus: true,
  });
  return query.data?.count ?? 0;
}

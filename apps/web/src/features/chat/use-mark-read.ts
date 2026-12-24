import {
  getApiChatConversationsInfiniteQueryKey,
  getApiChatUnreadCountQueryKey,
  putApiChatConversationsByAthleteIdRead,
  type ChatItem,
} from '@escolinha/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { readApiError } from '@/features/auth/api-error';
import { useRefreshNews } from '@/features/trainings/use-refresh-feedback';
import { compareItems, isFromSomeoneElse } from './timeline';

/**
 * Tells the API what was read: once when the conversation opens, then only when someone else's
 * item arrives and is really on screen. `updatedAt` changes on every poll, which is also when a
 * mark that failed is tried again.
 */
export function useMarkRead({
  athleteId,
  userId,
  items,
  reading,
  updatedAt,
}: {
  athleteId: string;
  userId: string;
  items: ChatItem[] | undefined;
  /** The end of the conversation is on screen. */
  reading: boolean;
  updatedAt: number;
}) {
  const queryClient = useQueryClient();
  const refreshNews = useRefreshNews();
  const marked = useRef<ChatItem>(null);
  const busy = useRef(false);

  useEffect(() => {
    const last = items?.at(-1);
    if (!reading || !last || busy.current || document.visibilityState === 'hidden') return;
    const before = marked.current;
    const isDue =
      before === null ||
      items!.some((item) => isFromSomeoneElse(item, userId) && compareItems(item, before) > 0);
    if (!isDue) return;

    busy.current = true;
    putApiChatConversationsByAthleteIdRead({
      path: { athleteId },
      body: { type: last.type, id: last.id },
      throwOnError: true,
    })
      .then(() => {
        marked.current = last;
        void queryClient.invalidateQueries({ queryKey: getApiChatUnreadCountQueryKey() });
        void queryClient.invalidateQueries({ queryKey: getApiChatConversationsInfiniteQueryKey() });
        // "Minha semana" counts the same training comments.
        void refreshNews();
      })
      .catch((error: unknown) => {
        // Refused: asking again would get the same answer until something new arrives.
        if (readApiError(error)) marked.current = last;
      })
      .finally(() => (busy.current = false));
  }, [athleteId, userId, items, reading, updatedAt, queryClient, refreshNews]);
}

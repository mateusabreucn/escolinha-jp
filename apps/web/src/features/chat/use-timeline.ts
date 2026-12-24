import { getApiChatConversationsByAthleteId, type ChatItem } from '@escolinha/api-client';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { readApiError } from '@/features/auth/api-error';
import { compareItems, mergeItems, refreshed, type TimelineData } from './timeline';

/** How often the open conversation asks for what is new. */
export const CONVERSATION_POLL_MS = 5_000;
const FIRST_PAGE = 30;
/** The most the API gives at once, to read a long loaded range again in few requests. */
const REFRESH_PAGE = 100;

/** The merged pages of one conversation, in memory only. Not a generated key: no route has this shape. */
export const timelineKey = (athleteId: string) => ['chatTimeline', athleteId] as const;

interface PageRequest {
  athleteId: string;
  before?: string;
  after?: string;
  limit?: number;
  signal?: AbortSignal;
}

async function loadPage({ athleteId, signal, ...query }: PageRequest) {
  const { data } = await getApiChatConversationsByAthleteId({
    path: { athleteId },
    query,
    signal,
    throwOnError: true,
  });
  return data;
}

/** The newest page, and then as far back as `oldest`: the range on screen, read again. */
async function loadRange(athleteId: string, oldest: ChatItem | undefined, signal: AbortSignal) {
  const limit = oldest ? REFRESH_PAGE : FIRST_PAGE;
  const newest = await loadPage({ athleteId, limit, signal });
  const fresh: TimelineData = {
    athlete: newest.athlete,
    canPost: newest.canPost,
    items: newest.items,
    olderCursor: newest.olderCursor,
    newerCursor: newest.newerCursor,
  };
  while (oldest && fresh.olderCursor !== null) {
    const first = fresh.items[0];
    if (!first || compareItems(first, oldest) <= 0) break;
    const page = await loadPage({ athleteId, limit, before: fresh.olderCursor, signal });
    fresh.items = mergeItems(fresh.items, page.items);
    fresh.olderCursor = page.olderCursor;
  }
  return fresh;
}

/** What came after `cursor`, asking again at once while the API says there is more. */
async function loadNewer(athleteId: string, cursor: string, signal: AbortSignal) {
  let page = await loadPage({ athleteId, after: cursor, signal });
  let items = page.items;
  while (page.hasNewer && page.newerCursor !== cursor) {
    cursor = page.newerCursor;
    page = await loadPage({ athleteId, after: cursor, signal });
    items = mergeItems(items, page.items);
  }
  return { ...page, items };
}

/** Applies a change the API already confirmed, so it shows without waiting for the next poll. */
export async function updateTimeline(
  queryClient: QueryClient,
  athleteId: string,
  change: (items: ChatItem[]) => ChatItem[],
) {
  const queryKey = timelineKey(athleteId);
  if (queryClient.getQueryData(queryKey) === undefined) return;
  // A read that left before the change would bring the old state back over it.
  const interrupted = queryClient.isFetching({ queryKey }) > 0;
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData<TimelineData>(
    queryKey,
    (data) => data && { ...data, items: change(data.items) },
  );
  if (interrupted) void queryClient.invalidateQueries({ queryKey });
}

/**
 * One conversation, kept up to date while it is on screen. Polling brings only what is new, and
 * deletions and edits do not come that way, so the whole loaded range is read again when the
 * conversation opens and when the window gets the focus back.
 */
export function useTimeline(athleteId: string) {
  const queryClient = useQueryClient();
  const queryKey = timelineKey(athleteId);
  // Refreshes asked for and done. A cancelled one is still due, and the next poll makes it.
  const wanted = useRef(1);
  const done = useRef(0);

  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<TimelineData> => {
      // Read at the last moment, after the requests: an older page may have arrived meanwhile.
      const current = () => queryClient.getQueryData<TimelineData>(queryKey);
      const known = current();
      if (!known || wanted.current > done.current) {
        const target = wanted.current;
        const fresh = await loadRange(athleteId, known?.items[0], signal);
        done.current = target;
        return refreshed(current(), fresh);
      }
      const newer = await loadNewer(athleteId, known.newerCursor, signal);
      const latest = current() ?? known;
      return {
        athlete: newer.athlete,
        canPost: newer.canPost,
        items: mergeItems(latest.items, newer.items),
        olderCursor: latest.olderCursor,
        newerCursor: newer.newerCursor,
      };
    },
    // An error on the first load waits for "Tentar novamente"; one on a poll just tries again. A
    // conversation that is gone is not asked for any more.
    refetchInterval: ({ state }) =>
      state.data === undefined || isGone(state.error) ? false : CONVERSATION_POLL_MS,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: 'always',
    staleTime: 0,
    retry: false,
  });

  const { refetch } = query;
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      // The tab coming back fires both events; the second finds the refresh already on its way.
      const asking = queryClient.isFetching({ queryKey: timelineKey(athleteId) }) > 0;
      if (asking && wanted.current > done.current) return;
      wanted.current += 1;
      void refetch();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('visibilitychange', refresh);
    };
  }, [refetch, queryClient, athleteId]);

  const [older, setOlder] = useState<'idle' | 'loading' | 'error'>('idle');
  const loadingOlder = useRef<AbortController>(null);
  useEffect(() => () => loadingOlder.current?.abort(), []);

  const loadOlder = useCallback(async () => {
    const key = timelineKey(athleteId);
    const before = queryClient.getQueryData<TimelineData>(key)?.olderCursor;
    if (!before || loadingOlder.current) return;
    const controller = new AbortController();
    loadingOlder.current = controller;
    setOlder('loading');
    try {
      const page = await loadPage({
        athleteId,
        before,
        limit: FIRST_PAGE,
        signal: controller.signal,
      });
      queryClient.setQueryData<TimelineData>(key, (data) =>
        // A refresh may have moved the start meanwhile; then this page no longer joins it.
        data && data.olderCursor === before
          ? { ...data, items: mergeItems(page.items, data.items), olderCursor: page.olderCursor }
          : data,
      );
      setOlder('idle');
    } catch {
      if (!controller.signal.aborted) setOlder('error');
    } finally {
      loadingOlder.current = null;
    }
  }, [athleteId, queryClient]);

  return {
    data: isGone(query.error) ? undefined : query.data,
    dataUpdatedAt: query.dataUpdatedAt,
    gone: isGone(query.error),
    failed: query.isError,
    retry: () => void refetch(),
    older,
    loadOlder,
  };
}

function isGone(error: unknown): boolean {
  const code = readApiError(error)?.code;
  return code === 'athlete_not_found' || code === 'forbidden';
}

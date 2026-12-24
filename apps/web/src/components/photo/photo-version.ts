import { useQuery, type QueryClient } from '@tanstack/react-query';

/**
 * The browser shows a picture it already has under the same address without asking again, even with
 * `no-store`, while the page stays open. The address of a photo never changes (`/api/me/photo` is
 * the same for everybody), so each photo address carries a version.
 */
const VERSION = 'photo-version';

/**
 * The version for photo addresses (`?v=`). It lives in the query cache only: every sign-out drops
 * that cache, so the next person on the device starts with another one. `owner` separates people
 * when the session changes under an open page (a sign-in in another tab).
 */
export function usePhotoVersion(owner = ''): number {
  const { data } = useQuery({
    queryKey: [VERSION, owner],
    // Nothing to fetch: the value is made here and changed by `renewPhotos`.
    enabled: false,
    initialData: () => Date.now(),
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data;
}

/** After a photo changed: every photo on the screen is asked for again, wherever it is shown. */
export function renewPhotos(queryClient: QueryClient) {
  queryClient.setQueriesData<number>({ queryKey: [VERSION] }, (version = 0) =>
    Math.max(Date.now(), version + 1),
  );
}

import { getApiAuthMeQueryKey } from '@escolinha/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { forgetPastRollCalls } from './forget-past-roll-calls';
import { invalidateRollCallCounts } from './invalidate-roll-call-counts';
import { getSyncState, onMarksAnswered, onSyncStateChange, requestSync, setSyncUser } from './sync';

/** While marks wait, the queue is tried again this often (M6-D6). */
export const SYNC_INTERVAL_MS = 30_000;

/** The start cleanup waits this long, so the first screen reads the database first. */
const START_CLEANUP_DELAY_MS = 500;

/**
 * Sends the offline roll call queue of the signed-in user (M6-D6): when the app opens, on the
 * `online` event, when the app returns to the foreground and every 30 s (a round with nothing
 * pending reads the local database only). `userId` is null while there is no confirmed session:
 * a user known only from this phone's cache never sends. After a 401 on any sync (also one a tap
 * started) the session query is read again, so the screen goes to `/entrar` as it does for any
 * ended session. Whatever screen is open, the counts of a roll call the server answered about are
 * read again.
 */
export function useAttendanceSync(userId: string | null) {
  const queryClient = useQueryClient();

  // When the app starts, whoever is (or is not) signed in: past roll calls with nothing to send go.
  // A moment after the first screen, so the cleanup never competes with that screen's reads.
  useEffect(() => {
    const timer = window.setTimeout(() => void forgetPastRollCalls(), START_CLEANUP_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (userId === null) return;
    setSyncUser(userId);
    const run = () => void requestSync();
    const stopWatching = onSyncStateChange(() => {
      const { syncing, lastOutcome } = getSyncState();
      if (!syncing && lastOutcome === 'unauthorized') {
        void queryClient.invalidateQueries({ queryKey: getApiAuthMeQueryKey() });
      }
    });
    const stopCounting = onMarksAnswered((target) => invalidateRollCallCounts(queryClient, target));
    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };
    run();
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(run, SYNC_INTERVAL_MS);
    return () => {
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
      stopWatching();
      stopCounting();
      setSyncUser(null);
    };
  }, [userId, queryClient]);
}

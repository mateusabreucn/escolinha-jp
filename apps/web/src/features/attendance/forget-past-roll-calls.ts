import { todayInBrazil } from '@/lib/format-day';
import { forgetRollCallsBefore } from './offline-db';
import { notifyQueueChanged } from './offline-queue';

// The roll calls a screen of this tab shows right now: a sync that finishes under it must not
// take the roll call away from the coach who is still using it.
const onScreen = new Map<string, number>();
const keyOf = (userId: string, sessionId: string) => `${userId}:${sessionId}`;

/** Marks a roll call as in use on screen until the returned function is called. */
export function keepOnScreen(userId: string, sessionId: string): () => void {
  const key = keyOf(userId, sessionId);
  onScreen.set(key, (onScreen.get(key) ?? 0) + 1);
  return () => {
    const left = (onScreen.get(key) ?? 1) - 1;
    if (left > 0) onScreen.set(key, left);
    else onScreen.delete(key);
  };
}

/**
 * Deletes the roll calls dated before today in Rio Verde that have nothing left to send: the
 * coach's phone does not keep the names of minors it no longer needs. Runs when the app starts and
 * after every sync. A roll call with a queued or refused mark, today's and the one on screen stay.
 * Never throws: a database the browser refuses has nothing to clean.
 */
export async function forgetPastRollCalls(now: Date = new Date()): Promise<void> {
  try {
    const deleted = await forgetRollCallsBefore(todayInBrazil(now), (userId, sessionId) =>
      onScreen.has(keyOf(userId, sessionId)),
    );
    if (deleted > 0) notifyQueueChanged();
  } catch {
    // Nothing stored, nothing to forget.
  }
}

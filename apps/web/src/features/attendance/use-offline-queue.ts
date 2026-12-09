import { useEffect, useState, useSyncExternalStore } from 'react';
import { readMarks, readRollCall, type QueuedMark, type StoredRollCall } from './offline-db';
import { onQueueChange } from './offline-queue';
import { targetKey, type RollCallTarget } from './source';
import { getSyncState, onSyncStateChange } from './sync';

/**
 * A value read from the offline database, read again on every change of the queue. `undefined`
 * until the first read; a slower, older read never overwrites a newer one.
 */
function useDatabaseValue<T>(read: (() => Promise<T>) | null, key: string): T | undefined {
  const [value, setValue] = useState<{ key: string; value: T } | undefined>(undefined);
  useEffect(() => {
    if (read === null) return;
    let version = 0;
    let active = true;
    const load = () => {
      version += 1;
      const mine = version;
      read()
        .then((next) => {
          if (active && mine === version) setValue({ key, value: next });
        })
        // A database the browser refuses (private mode, quota) behaves as an empty one.
        .catch(() => undefined);
    };
    load();
    const stop = onQueueChange(load);
    return () => {
      active = false;
      stop();
    };
    // `read` is rebuilt every render; `key` says when it reads something else.
  }, [key]);
  return value?.key === key ? value.value : undefined;
}

/** Every queued and refused mark of the user, in tap order. */
export function useQueuedMarks(userId: string | null): QueuedMark[] | undefined {
  return useDatabaseValue(userId === null ? null : () => readMarks(userId), `marks:${userId}`);
}

/** `null` when this phone has no copy of the roll call yet. */
export function useStoredRollCall(
  userId: string,
  target: RollCallTarget,
): StoredRollCall | null | undefined {
  return useDatabaseValue(
    async () => (await readRollCall(userId, target)) ?? null,
    `roll-call:${userId}:${targetKey(target)}`,
  );
}

export function useSyncState() {
  return useSyncExternalStore(onSyncStateChange, getSyncState);
}

/** `navigator.onLine`, kept current by the `online` and `offline` events. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener('online', listener);
      window.addEventListener('offline', listener);
      return () => {
        window.removeEventListener('online', listener);
        window.removeEventListener('offline', listener);
      };
    },
    () => navigator.onLine,
  );
}

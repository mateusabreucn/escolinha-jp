import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

/** The signal as TanStack Query sees it, so the notice and the paused requests always agree. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (onChange) => onlineManager.subscribe(onChange),
    () => onlineManager.isOnline(),
  );
}

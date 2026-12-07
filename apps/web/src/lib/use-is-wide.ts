import { useCallback, useSyncExternalStore } from 'react';

/** Tailwind's `sm` breakpoint: lists become tables from here up. */
const SM = '40rem';

/**
 * True from `minWidth` (a CSS length, `sm` by default) up. Phones, and environments without
 * `matchMedia`, get false.
 */
export function useIsWide(minWidth: string = SM): boolean {
  const query = `(min-width: ${minWidth})`;
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window.matchMedia !== 'function') return () => undefined;
      const media = window.matchMedia(query);
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    },
    [query],
  );
  const snapshot = () =>
    typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

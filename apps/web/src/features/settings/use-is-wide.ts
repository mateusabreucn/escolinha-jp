import { useSyncExternalStore } from 'react';

/** Tailwind's `sm` breakpoint: lists become tables from here up. */
const SM_QUERY = '(min-width: 40rem)';

function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const media = window.matchMedia(SM_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function snapshot() {
  return typeof window.matchMedia === 'function' && window.matchMedia(SM_QUERY).matches;
}

/** True from the `sm` breakpoint up. Phones, and environments without `matchMedia`, get false. */
export function useIsWide(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

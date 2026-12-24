import { useSyncExternalStore } from 'react';

function subscribe(listener: () => void) {
  document.addEventListener('fullscreenchange', listener);
  return () => document.removeEventListener('fullscreenchange', listener);
}

const isFullscreen = () => Boolean(document.fullscreenElement);

/**
 * The browser's full screen. `active` is what the browser says, not what was asked for: the person
 * can also leave with Escape. `supported` is false on an iPhone, where a page cannot do it.
 */
export function useFullscreen() {
  const active = useSyncExternalStore(subscribe, isFullscreen);
  return {
    supported: Boolean(document.fullscreenEnabled),
    active,
    toggle: () => {
      const asked = isFullscreen()
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen();
      // Refused by the browser: the screen, and the label with it, stay as they are.
      asked.catch(() => undefined);
    },
  };
}

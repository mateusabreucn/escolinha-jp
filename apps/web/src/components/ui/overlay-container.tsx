import { createContext, useContext } from 'react';

/**
 * Where a popover (the open list of a `Select`) is rendered. `null` means `document.body`. A
 * `Dialog` provides its own panel: an `aria-modal` dialog hides everything outside it from screen
 * readers, so a list rendered in `body` would be unreachable, and the focus trap would fight it.
 */
const OverlayContainerContext = createContext<HTMLElement | null>(null);

export const OverlayContainerProvider = OverlayContainerContext.Provider;

export function useOverlayContainer(): HTMLElement | null {
  return useContext(OverlayContainerContext);
}

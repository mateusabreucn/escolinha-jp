import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Where a tab's primary action ("Novo item", "Emprestar") goes: the actions slot of the page's
 * `PageHeader`. `undefined` means no page provides one (the tab is used on its own), `null` that
 * the slot is not mounted yet.
 */
const SlotContext = createContext<HTMLElement | null | undefined>(undefined);

export const HeaderActionSlot = SlotContext.Provider;

/** Renders its children in the page header's actions slot, or in place when there is none. */
export function HeaderAction({ children }: { children: ReactNode }) {
  const slot = useContext(SlotContext);
  if (slot === undefined) return <>{children}</>;
  return slot === null ? null : createPortal(children, slot);
}

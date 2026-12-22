import { X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { OverlayContainerProvider } from './overlay-container';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open dialogs, oldest first. Only the last one (the topmost) handles the keyboard. */
const openDialogs: symbol[] = [];

interface DialogProps {
  title: string;
  /** `alertdialog` for confirmations of a destructive action. */
  role?: 'dialog' | 'alertdialog';
  onClose: () => void;
  /**
   * For dialogs that only show information: an X button that stays on screen while the content
   * scrolls, and closing on a click outside. Forms leave it off, so typing is never lost.
   */
  dismissible?: boolean;
  /** A wider panel from `sm`, for tables. */
  wide?: boolean;
  children: ReactNode;
}

/**
 * A modal dialog, mounted only while it is open. Focus moves inside on open, Tab stays inside,
 * Escape closes, and focus returns to the element that opened it. On a phone it is a sheet at the
 * bottom of the screen; from `sm` up it is centered.
 */
export function Dialog({
  title,
  role = 'dialog',
  onClose,
  dismissible = false,
  wide = false,
  children,
}: DialogProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  // Popovers opened from inside (the Select list) render in the panel, so the modal stays one unit.
  const [panelNode, setPanelNode] = useState<HTMLDivElement | null>(null);
  const setPanel = useCallback((node: HTMLDivElement | null) => {
    panel.current = node;
    setPanelNode(node);
  }, []);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // A press that starts inside and ends on the backdrop (selecting text) does not close.
  const pressedOutside = useRef(false);

  useEffect(() => {
    const id = Symbol('dialog');
    openDialogs.push(id);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = panel.current?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel.current)?.focus();

    // On `document`, not on the dialog: a disabled submit button drops focus to <body>, and
    // key events no longer reach the dialog from there.
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (openDialogs[openDialogs.length - 1] !== id) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (!firstItem || !lastItem) {
        event.preventDefault();
        return;
      }
      const active = document.activeElement;
      if (!(active instanceof Node) || !panel.current.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? lastItem : firstItem).focus();
      } else if (event.shiftKey && active === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && active === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      openDialogs.splice(openDialogs.indexOf(id), 1);
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/50 sm:items-center sm:p-4"
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        const outside = pressedOutside.current && event.target === event.currentTarget;
        if (dismissible && outside) onClose();
      }}
    >
      <div
        ref={setPanel}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'max-h-[90dvh] w-full overflow-y-auto rounded-t-lg border border-border bg-background p-4 shadow-lg focus:outline-none sm:rounded-lg',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
        )}
      >
        {dismissible ? (
          <div className="sticky -top-4 -mx-4 -mt-4 mb-3 flex items-center justify-between gap-2 border-b border-border bg-background py-1 pr-1 pl-4">
            <h2 id={titleId} className="text-lg font-semibold">
              {title}
            </h2>
            <button
              type="button"
              aria-label="Fechar"
              className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
              onClick={onClose}
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>
        ) : (
          <h2 id={titleId} className="mb-3 text-lg font-semibold">
            {title}
          </h2>
        )}
        <OverlayContainerProvider value={panelNode}>{children}</OverlayContainerProvider>
      </div>
    </div>,
    document.body,
  );
}

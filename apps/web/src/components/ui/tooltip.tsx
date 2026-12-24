import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { createContext, useContext, useState, type ComponentProps, type ReactElement } from 'react';
import { cn } from '@/lib/utils';
import { useOverlayContainer } from './overlay-container';

/** Long enough not to flash on the way to somewhere else. */
const DELAY_MS = 400;
/** After one tooltip closes, a neighbour opened within this time shows with no wait. */
const SKIP_DELAY_MS = 300;

/**
 * Whether the focus is moved by the keyboard: true after Tab, false after a press. A dialog that
 * closes gives the focus back to its button, which must not open a tooltip nobody asked for, least
 * of all on a touch screen, where nothing would close it.
 */
let keyboardFocus = true;
document.addEventListener('pointerdown', () => (keyboardFocus = false), true);
document.addEventListener(
  'keydown',
  (event) => {
    if (event.key === 'Tab') keyboardFocus = true;
  },
  true,
);

const HasProvider = createContext(false);

/** Mounted once at the app root, so neighbouring tooltips share the delay. */
export function TooltipProvider({ children }: Pick<ComponentProps<'div'>, 'children'>) {
  return (
    <HasProvider value={true}>
      <TooltipPrimitive.Provider delayDuration={DELAY_MS} skipDelayDuration={SKIP_DELAY_MS}>
        {children}
      </TooltipPrimitive.Provider>
    </HasProvider>
  );
}

interface TooltipProps extends Pick<
  ComponentProps<typeof TooltipPrimitive.Content>,
  'side' | 'align' | 'alignOffset'
> {
  /** The text. `null` keeps the tooltip closed, for a trigger that has nothing to add. */
  label: string | null;
  /** The element that has the tooltip: one focusable element that takes a ref. */
  children: ReactElement;
}

/**
 * shadcn/ui `tooltip` (CLI 4.24.1) on Radix, as one component: it names what an icon does, or shows
 * the text a cell had to cut. It opens on hover after a short wait and on keyboard focus at once,
 * closes on Escape and never opens on touch, so it can never be the only place of an information:
 * an icon-only button keeps its `aria-label`. Never use the native `title` instead.
 *
 * ```tsx
 * <Tooltip label="Sair">
 *   <Button aria-label="Sair"><LogOut aria-hidden /></Button>
 * </Tooltip>
 * ```
 */
export function Tooltip({
  label,
  children,
  side = 'top',
  align = 'center',
  alignOffset,
}: TooltipProps) {
  const container = useOverlayContainer();
  const shared = useContext(HasProvider);
  const [open, setOpen] = useState(false);
  const tooltip = (
    <TooltipPrimitive.Root open={open && label !== null} onOpenChange={setOpen}>
      <TooltipPrimitive.Trigger
        asChild
        onPointerLeave={() => {
          // With nothing on screen Radix has nothing to close.
          if (label === null) setOpen(false);
        }}
        onFocus={(event) => {
          // Radix leaves the focus alone when the event is already handled.
          if (!keyboardFocus) event.preventDefault();
        }}
      >
        {children}
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal container={container}>
        <TooltipPrimitive.Content
          data-slot="tooltip-content"
          side={side}
          align={align}
          alignOffset={alignOffset}
          sideOffset={6}
          collisionPadding={8}
          // The dialog around it must not also react to the Escape that closes the tooltip.
          onEscapeKeyDown={(event) => event.stopPropagation()}
          className={cn(
            'z-50 max-w-80 rounded-md bg-foreground px-2.5 py-1.5 text-sm text-background shadow-md [overflow-wrap:anywhere]',
            // Only the one that waited fades in; a neighbour and the keyboard get it at once.
            'origin-(--radix-tooltip-content-transform-origin) transition-[opacity,scale] duration-125 ease-out motion-reduce:transition-none',
            'data-[state=delayed-open]:starting:scale-97 data-[state=delayed-open]:starting:opacity-0',
          )}
        >
          {label}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
  return shared ? tooltip : <TooltipProvider>{tooltip}</TooltipProvider>;
}

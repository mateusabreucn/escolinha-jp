import { ArrowLeft, X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useVisualViewport } from './use-visual-viewport';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex="0"]';

/** Keys of the open chat. It listens before the page, and steps back for any dialog above it. */
function useChatKeys({
  open,
  modal,
  panel,
  launcher,
  onClose,
}: {
  open: boolean;
  modal: boolean;
  panel: RefObject<HTMLElement | null>;
  launcher: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const root = panel.current;
      if (!root) return;
      const covered = [...document.querySelectorAll('[aria-modal="true"]')].some(
        (dialog) => dialog !== root,
      );
      if (covered) return;
      const active = document.activeElement;
      if (event.key === 'Escape') {
        // From `md` the page is in use too: Escape in one of its fields is not for the chat.
        const ours = root.contains(active) || active === launcher.current;
        // Escape while an accent or a word is being composed only cancels it.
        if (event.isComposing || (!ours && active !== document.body)) return;
        event.preventDefault();
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key !== 'Tab' || !modal) return;
      const stops = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = stops[0];
      const last = stops.at(-1);
      if (!first || !last) return;
      const outside = !root.contains(active);
      if (event.shiftKey && (outside || active === first || active === root)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (outside || active === last)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open, modal, panel, launcher]);
}

/**
 * The window of the chat. From `md` it sits above the button and the page around stays usable; below
 * it takes the whole screen, down to where the keyboard starts.
 */
export function ChatPanel({
  id,
  open,
  wide,
  title,
  subtitle,
  label,
  launcher,
  onBack,
  onClose,
  children,
}: {
  id: string;
  /** `false` while it animates out. */
  open: boolean;
  wide: boolean;
  title: string;
  subtitle?: string;
  label: string;
  launcher: RefObject<HTMLElement | null>;
  /** The way back to the list, when there is one. */
  onBack?: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const subtitleId = useId();
  const free = useVisualViewport(open && !wide);
  useChatKeys({ open, modal: !wide, panel, launcher, onClose });

  // A new view takes the focus, unless its own field already did.
  useEffect(() => {
    if (open && !panel.current?.contains(document.activeElement)) {
      panel.current?.focus({ preventScroll: true });
    }
  }, [open, label]);

  return (
    <section
      ref={panel}
      id={id}
      role="dialog"
      aria-label={label}
      aria-describedby={subtitle ? subtitleId : undefined}
      aria-modal={wide ? undefined : true}
      inert={!open}
      tabIndex={-1}
      style={free ? { top: free.top, height: free.height, bottom: 'auto' } : undefined}
      className={cn(
        'fixed inset-0 z-40 flex flex-col overflow-hidden bg-background text-foreground focus:outline-none',
        'md:inset-auto md:right-6 md:bottom-23 md:h-[min(40rem,100dvh-11rem)] md:min-h-[min(20rem,100dvh-6.75rem)] md:w-90',
        'md:rounded-lg md:border md:border-border md:surface-raised md:shadow-md',
        // Grows out of the button. A phone changes screens at once, as the Back button does.
        'md:origin-bottom-right md:transition-[opacity,scale] md:duration-150 md:ease-[cubic-bezier(0.23,1,0.32,1)] md:starting:scale-97 md:starting:opacity-0',
        'motion-reduce:transition-opacity motion-reduce:starting:scale-100',
        !open && 'opacity-0 md:scale-97 motion-reduce:scale-100',
      )}
    >
      <header className="flex shrink-0 items-center gap-1 border-b border-border pt-[env(safe-area-inset-top)] md:pt-0">
        <div className="flex min-h-14 min-w-0 flex-1 items-center gap-1 py-1.5 pr-1 pl-1">
          {onBack && (
            <Tooltip label="Voltar para as conversas" side="bottom" align="start">
              <Button
                type="button"
                variant="ghost"
                aria-label="Voltar para as conversas"
                className="min-w-11 px-0 md:min-w-control"
                onClick={onBack}
              >
                <ArrowLeft aria-hidden />
              </Button>
            </Tooltip>
          )}
          <div className={cn('min-w-0 flex-1', !onBack && 'pl-3')}>
            <h2 className="line-clamp-2 text-lg leading-tight font-semibold [overflow-wrap:anywhere]">
              {title}
            </h2>
            {subtitle && (
              <p id={subtitleId} className="text-xs text-muted-foreground">
                {subtitle}
              </p>
            )}
          </div>
          <Tooltip label="Fechar" side="bottom" align="end">
            <Button
              type="button"
              variant="ghost"
              aria-label="Fechar conversas"
              className="min-w-11 px-0 md:min-w-control"
              onClick={onClose}
            >
              <X aria-hidden />
            </Button>
          </Tooltip>
        </div>
      </header>
      {children}
    </section>
  );
}

import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Toaster as Sonner, toast as sonnerToast, type ExternalToast } from 'sonner';
// Sonner also adds these rules in a `<style>` of its own, which the panel's `style-src 'self'` refuses:
// without this file a toast is drawn below the page, where nobody sees it.
import 'sonner/dist/styles.css';
import { cn } from '@/lib/utils';

/** How long a toast stays (the card's own timer): an error is read more slowly than a confirmation. */
const DURATION_MS = { success: 4000, info: 4000, error: 8000 } as const;
const MAX_VISIBLE = 3;

type ToastKind = keyof typeof DURATION_MS;

const KINDS: Record<ToastKind, { icon: ReactNode; role: 'status' | 'alert' }> = {
  success: {
    icon: <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-success" />,
    role: 'status',
  },
  error: {
    icon: <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger" />,
    role: 'alert',
  },
  info: {
    icon: <Info aria-hidden="true" className="size-5 shrink-0 text-info" />,
    role: 'status',
  },
};

/**
 * One toast: status icon, one line of text and a close button. The icon and the text carry the
 * state, never the colour alone. Success and info are polite (`status`), errors assertive (`alert`).
 */
function ToastCard({
  id,
  kind,
  message,
}: {
  id: string | number;
  kind: ToastKind;
  message: string;
}) {
  const { icon, role } = KINDS[kind];
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  // Sonner pauses on hover only, so the timer lives here: it also stops while keyboard focus is
  // inside the card, and resumes with the time that was left.
  const remaining = useRef<number>(DURATION_MS[kind]);
  useEffect(() => {
    if (paused) return;
    const startedAt = Date.now();
    const timer = setTimeout(() => sonnerToast.dismiss(id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - startedAt;
    };
  }, [paused, id]);

  return (
    <div
      role={role}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      className={cn(
        'pointer-events-auto flex w-full items-center gap-3 rounded-md border border-border',
        'surface-raised p-3 font-sans text-base text-foreground shadow-md md:text-sm',
      )}
    >
      {icon}
      <p className="min-w-0 flex-1">{message}</p>
      <button
        type="button"
        aria-label="Fechar"
        onClick={() => sonnerToast.dismiss(id)}
        className={cn(
          'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md',
          'text-muted-foreground hover:bg-muted md:size-8',
        )}
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}

function show(kind: ToastKind, message: string, options?: ExternalToast) {
  return sonnerToast.custom((id) => <ToastCard id={id} kind={kind} message={message} />, {
    // Sonner never times it out: the card does, so that focus can pause it too.
    duration: Infinity,
    ...options,
  });
}

/** `toast.success(message)`, `toast.error(message)`, `toast.info(message)`: pt-BR text, one line. */
export const toast = {
  success: (message: string, options?: ExternalToast) => show('success', message, options),
  error: (message: string, options?: ExternalToast) => show('error', message, options),
  info: (message: string, options?: ExternalToast) => show('info', message, options),
  dismiss: (id?: string | number) => sonnerToast.dismiss(id),
};

/**
 * The toast region, mounted once at the app root. Bottom-right on desktop; on a phone it spans the
 * width at the bottom (Sonner switches below 600 px). Hover and keyboard focus pause the timers,
 * at most 3 are visible, and the region itself is not focusable, so it never traps focus.
 */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      visibleToasts={MAX_VISIBLE}
      gap={8}
      // The bottom comes from CSS variables (`index.css`): 72 px, above the tab bar (about 56 px),
      // only while the signed-in shell is on screen and flags it; 16 px on a phone and 24 px from
      // 600 px up everywhere else (login, enrollment form…), where nothing sits at the bottom.
      offset={{ top: 24, right: 24, left: 24, bottom: 'var(--toast-bottom, 24px)' }}
      mobileOffset={{ left: 16, right: 16, top: 16, bottom: 'var(--toast-bottom-mobile, 16px)' }}
      hotkey={[]}
      containerAriaLabel="Notificações"
      toastOptions={{ className: 'w-(--width)' }}
      style={{ '--width': '22.5rem' } as React.CSSProperties}
    />
  );
}

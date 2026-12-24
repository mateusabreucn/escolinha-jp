import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** The error line of a dialog or a tab: one message, announced when it appears. */
export function FormError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm font-medium text-danger">
      {children}
    </p>
  );
}

/** A confirmation or an outcome that is not an error, announced politely. */
export function StatusNote({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="text-sm font-medium text-success">
      {children}
    </p>
  );
}

export function LoadingNote() {
  return (
    <p role="status" className="text-sm text-muted-foreground">
      Carregando…
    </p>
  );
}

/** An error that can be tried again. */
export function RetryNote({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3">
      <p>{message}</p>
      <Button variant="secondary" onClick={onRetry}>
        Tentar novamente
      </Button>
    </div>
  );
}

/** Cancel and submit, stacked on a phone and side by side from `sm`. */
export function DialogActions({
  submitLabel,
  pendingLabel = 'Enviando…',
  pending,
  disabled = false,
  onCancel,
}: {
  submitLabel: string;
  pendingLabel?: string;
  pending: boolean;
  disabled?: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button type="button" variant="secondary" onClick={onCancel}>
        Cancelar
      </Button>
      <Button type="submit" disabled={pending || disabled}>
        {pending ? pendingLabel : submitLabel}
      </Button>
    </div>
  );
}

/**
 * The group's colour as a filled dot with a dark edge. Colour only helps: the name is always
 * written next to it. The yellow is a background, never text, and the edge keeps it visible on white.
 */
export function GroupSwatch({ color, className }: { color: string | null; className?: string }) {
  if (color === null) return null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block size-4 shrink-0 rounded-full border border-foreground/40',
        className,
      )}
      style={{ backgroundColor: color }}
    />
  );
}

export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'accent' | 'danger';
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'max-w-full shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium',
        tone === 'accent' && 'border-accent bg-accent text-accent-foreground',
        tone === 'danger' && 'border-danger text-danger',
        tone === 'neutral' && 'border-border text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}

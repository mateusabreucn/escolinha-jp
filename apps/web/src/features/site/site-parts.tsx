import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Tooltip } from '@/components/ui/tooltip';
import { Badge, FormError } from '@/features/groups/ui-parts';
import { EXAMPLE_BADGE, EXAMPLE_HINT } from './labels';

/** The mark of demo content (M9-D22): shown until management edits the item and the API clears it. */
export function SampleBadge() {
  return (
    <Tooltip label={EXAMPLE_HINT}>
      {/* Focusable, so the hint also opens with the keyboard. */}
      <span
        tabIndex={0}
        className="inline-flex rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <Badge tone="neutral">{EXAMPLE_BADGE}</Badge>
        <span className="sr-only">. {EXAMPLE_HINT}</span>
      </span>
    </Tooltip>
  );
}

/** The message under a field, linked to it with `aria-describedby`. */
export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="text-sm font-medium text-danger">
      {children}
    </p>
  );
}

/** Confirmation of a destructive action: names the thing, and keeps the error inside. */
export function ConfirmDeleteDialog({
  title,
  message,
  pending,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  pending: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={title} role="alertdialog" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">{message}</p>
        {error && <FormError>{error}</FormError>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" disabled={pending} onClick={onConfirm}>
            {pending ? 'Excluindo…' : 'Excluir'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

import { STORED_ROLES, type StoredRole } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { roleLabels } from './labels';

/** The error line of a dialog form: one message, announced when it appears. */
export function FormError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm font-medium text-danger">
      {children}
    </p>
  );
}

/** Role checkboxes. The value stays in `STORED_ROLES` order whatever the click order. */
export function RolesFieldset({
  value,
  onChange,
  disabled,
}: {
  value: StoredRole[];
  onChange: (next: StoredRole[]) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-1" disabled={disabled}>
      <legend className="mb-1 text-sm font-medium">Papéis</legend>
      {STORED_ROLES.map((role) => (
        <label key={role} className="flex min-h-11 items-center gap-3 text-base">
          <input
            type="checkbox"
            className="size-5 accent-primary"
            checked={value.includes(role)}
            onChange={(event) =>
              onChange(
                STORED_ROLES.filter((r) => (r === role ? event.target.checked : value.includes(r))),
              )
            }
          />
          {roleLabels[role]}
        </label>
      ))}
    </fieldset>
  );
}

/** Cancel and submit, stacked on a phone and side by side from `sm`. */
export function DialogActions({
  submitLabel,
  pending,
  onCancel,
}: {
  submitLabel: string;
  pending: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button type="button" variant="secondary" onClick={onCancel}>
        Cancelar
      </Button>
      <Button type="submit" disabled={pending}>
        {pending ? 'Enviando…' : submitLabel}
      </Button>
    </div>
  );
}

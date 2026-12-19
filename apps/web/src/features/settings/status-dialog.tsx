import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { messageForError } from '@/features/auth/api-error';
import { FormError } from './form-parts';
import { CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR } from './labels';
import { affectedAthletesOf } from './affected-athletes';
import { useInvalidateCatalogs } from './use-invalidate-catalogs';

export type StatusKind = 'deactivate' | 'reactivate';

function athletesLeftWithoutCategory(count: number): string {
  return count === 1 ? '1 atleta ficará sem categoria.' : `${count} atletas ficarão sem categoria.`;
}

/**
 * Asks before deactivating or reactivating a catalog item. A category with active athletes makes
 * the API answer 409 with their number; the dialog then shows it and only resends with
 * `confirm: true` when the user confirms again.
 */
export function StatusDialog({
  kind,
  name,
  run,
  onClose,
}: {
  kind: StatusKind;
  name: string;
  /** Sends the change. `confirm` is true only on the second step. */
  run: (confirm: boolean) => Promise<unknown>;
  onClose: () => void;
}) {
  const invalidate = useInvalidateCatalogs();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [affected, setAffected] = useState<number | null>(null);

  async function send(confirm: boolean) {
    setPending(true);
    setError(null);
    try {
      await run(confirm);
      await invalidate();
      onClose();
    } catch (caught) {
      const count = affectedAthletesOf(caught);
      if (count !== null && !confirm) setAffected(count);
      else setError(messageForError(caught, CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR));
      setPending(false);
    }
  }

  const deactivating = kind === 'deactivate';
  const confirming = affected !== null;
  let text: string;
  if (confirming)
    text = `${athletesLeftWithoutCategory(affected)} Desativar "${name}" mesmo assim?`;
  else if (deactivating)
    text =
      'Este item deixa de ser oferecido nas escolhas novas. O que já foi registrado com ele continua igual. Você pode reativar depois.';
  else text = 'Este item volta a ser oferecido nas escolhas.';

  let action = deactivating ? 'Desativar' : 'Reativar';
  if (confirming) action = 'Desativar mesmo assim';

  return (
    <Dialog
      role="alertdialog"
      title={`${deactivating ? 'Desativar' : 'Reativar'} ${name}?`}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm">{text}</p>
        {error && <FormError>{error}</FormError>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" disabled={pending} onClick={() => void send(confirming)}>
            {pending ? 'Enviando…' : action}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

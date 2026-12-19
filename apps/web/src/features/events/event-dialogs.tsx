import {
  deleteApiEventsByIdMutation,
  getApiEventsByIdQueryKey,
  postApiEventsByIdCancelMutation,
  type EventFullView,
} from '@escolinha/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { FormError } from '@/features/groups/ui-parts';
import { invalidateEventLists, useSavedEvent } from './event-queries';
import { ACTION_ERROR, eventErrorMessage } from './labels';

/** The event changed under the person: read it again so the buttons match what is allowed. */
function useReload(id: string) {
  const queryClient = useQueryClient();
  return () =>
    void queryClient.invalidateQueries({ queryKey: getApiEventsByIdQueryKey({ path: { id } }) });
}

export function CancelEventDialog({
  event,
  onClose,
}: {
  event: EventFullView;
  onClose: () => void;
}) {
  const id = useId();
  const remember = useSavedEvent();
  const reload = useReload(event.id);
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  // On the hook and not on `mutate`: this runs even when the dialog was closed while saving.
  const cancel = useMutation({
    ...postApiEventsByIdCancelMutation(),
    onSuccess: remember,
    onError: reload,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = reason.trim();
    setMissing(trimmed === '');
    if (trimmed === '') return;
    cancel.mutate({ path: { id: event.id }, body: { reason: trimmed } }, { onSuccess: onClose });
  }

  const message = missing
    ? 'Informe o motivo.'
    : cancel.isError
      ? eventErrorMessage(cancel.error, ACTION_ERROR)
      : null;

  return (
    <Dialog title={`Cancelar "${event.title}"?`} role="alertdialog" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm">
          O cancelamento é definitivo. O evento continua na lista como cancelado.
        </p>
        <div className="flex flex-col gap-1">
          <Label htmlFor={id}>Motivo do cancelamento</Label>
          <textarea
            id={id}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="min-h-24 w-full rounded-md border border-border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
        </div>
        {message && <FormError>{message}</FormError>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" disabled={cancel.isPending}>
            {cancel.isPending ? 'Cancelando…' : 'Confirmar cancelamento'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function DeleteEventDialog({
  event,
  onClose,
}: {
  event: EventFullView;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const reload = useReload(event.id);
  const remove = useMutation({
    ...deleteApiEventsByIdMutation(),
    onSuccess: async () => {
      await navigate('/eventos');
      queryClient.removeQueries({
        queryKey: getApiEventsByIdQueryKey({ path: { id: event.id } }),
      });
      await invalidateEventLists(queryClient);
    },
    onError: reload,
  });

  return (
    <Dialog title={`Excluir "${event.title}"?`} role="alertdialog" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">Este evento será excluído e isso não poderá ser desfeito.</p>
        {remove.isError && <FormError>{eventErrorMessage(remove.error, ACTION_ERROR)}</FormError>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button
            type="button"
            disabled={remove.isPending}
            onClick={() => remove.mutate({ path: { id: event.id } })}
          >
            {remove.isPending ? 'Excluindo…' : 'Excluir'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

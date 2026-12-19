import { deleteApiEventsByIdParticipationsByParticipationIdMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormError } from '@/features/groups/ui-parts';
import { useInvalidateParticipants } from './event-queries';
import { ACTION_ERROR, eventErrorMessage } from './labels';
import type { ParticipantRow } from './pending';

export function RemoveParticipantDialog({
  eventId,
  row,
  onClose,
}: {
  eventId: string;
  row: ParticipantRow;
  onClose: () => void;
}) {
  const invalidate = useInvalidateParticipants();
  const remove = useMutation({
    ...deleteApiEventsByIdParticipationsByParticipationIdMutation(),
    // Success or not, the list may have changed.
    onSettled: invalidate,
  });

  return (
    <Dialog title={`Remover ${row.name} do evento?`} role="alertdialog" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">O atleta sai da lista deste evento.</p>
        {remove.isError && <FormError>{eventErrorMessage(remove.error, ACTION_ERROR)}</FormError>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button
            type="button"
            disabled={remove.isPending}
            onClick={() =>
              remove.mutate(
                { path: { id: eventId, participationId: row.participationId } },
                { onSuccess: onClose },
              )
            }
          >
            {remove.isPending ? 'Removendo…' : 'Remover'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

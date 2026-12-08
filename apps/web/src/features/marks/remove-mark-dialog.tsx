import { deleteApiPersonalMarksByIdMutation, type PersonalMarkEntry } from '@escolinha/api-client';
import { formatMark } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import { formatDay } from '@/lib/format-day';
import { ACTION_ERROR, markErrorMessage } from './labels';
import { useInvalidateMarks } from './mark-queries';

export function RemoveMarkDialog({
  row,
  onClose,
}: {
  row: PersonalMarkEntry;
  onClose: () => void;
}) {
  const invalidate = useInvalidateMarks();
  const remove = useMutation({ ...deleteApiPersonalMarksByIdMutation(), onSettled: invalidate });

  function submit(e: FormEvent) {
    e.preventDefault();
    remove.mutate({ path: { id: row.personalMarkId } }, { onSuccess: onClose });
  }

  return (
    <Dialog
      role="alertdialog"
      title={`Excluir a marca ${formatMark(row.value, row.discipline.measurement)} em ${row.discipline.name} de ${formatDay(row.date)}?`}
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        {remove.isError && <FormError>{markErrorMessage(remove.error, ACTION_ERROR)}</FormError>}
        <DialogActions
          submitLabel="Excluir"
          pendingLabel="Excluindo…"
          pending={remove.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

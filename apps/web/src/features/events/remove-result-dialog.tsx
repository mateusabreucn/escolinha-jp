import {
  deleteApiCompetitionResultsByIdMutation,
  type CompetitionResult,
} from '@escolinha/api-client';
import { resultPhaseLabels } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import { ACTION_ERROR, resultErrorMessage } from './labels';
import { useInvalidateResults } from './result-queries';

export function RemoveResultDialog({
  row,
  onClose,
}: {
  row: CompetitionResult;
  onClose: () => void;
}) {
  const invalidate = useInvalidateResults();
  const remove = useMutation({
    ...deleteApiCompetitionResultsByIdMutation(),
    onSettled: invalidate,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    remove.mutate({ path: { id: row.id } }, { onSuccess: onClose });
  }

  return (
    <Dialog
      role="alertdialog"
      title={`Excluir o resultado de ${row.athleteName} em ${row.discipline.name} (${resultPhaseLabels[row.phase]})?`}
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        {remove.isError && <FormError>{resultErrorMessage(remove.error, ACTION_ERROR)}</FormError>}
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

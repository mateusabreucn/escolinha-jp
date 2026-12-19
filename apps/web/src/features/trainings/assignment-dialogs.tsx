import {
  deleteApiAssignmentsByIdMutation,
  patchApiAssignmentsByIdMutation,
  type Assignment,
} from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import { assignmentErrorMessage, weekOfDay } from './assignment-labels';
import { useInvalidateAssignments } from './use-invalidate-assignments';
import {
  WhenWhereFields,
  useActiveLocations,
  whenWhereErrors,
  whenWhereOf,
  type WhenWhere,
  type WhenWhereErrors,
} from './when-where-fields';

/** Changes when and where; the training and who receives it never change (M5-D8). */
export function EditAssignmentDialog({
  assignment,
  onClose,
}: {
  assignment: Assignment;
  onClose: () => void;
}) {
  const invalidate = useInvalidateAssignments();
  const update = useMutation({
    ...patchApiAssignmentsByIdMutation(),
    // Runs even when the dialog was closed while saving.
    onSettled: () => void invalidate(),
  });
  const locations = useActiveLocations();
  const [when, setWhen] = useState<WhenWhere>(() => whenWhereOf(assignment));
  const [errors, setErrors] = useState<WhenWhereErrors>({});

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    update.reset();
    const found = whenWhereErrors(when);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    // An unchanged place is left out: one that left the active list would be refused.
    const moved = when.locationId !== (assignment.location?.id ?? '');
    update.mutate(
      {
        path: { id: assignment.id },
        body: {
          date: when.date,
          startTime: when.startTime || null,
          endTime: when.endTime || null,
          ...(moved && { locationId: when.locationId || null }),
        },
      },
      { onSuccess: () => onClose() },
    );
  }

  return (
    <Dialog title="Editar treino agendado" onClose={onClose}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <WhenWhereFields
          value={when}
          errors={errors}
          locations={locations}
          current={assignment.location}
          onChange={(patch) => setWhen((current) => ({ ...current, ...patch }))}
        />
        {update.isError && <FormError>{assignmentErrorMessage(update.error)}</FormError>}
        <DialogActions
          submitLabel="Salvar"
          pendingLabel="Salvando…"
          pending={update.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

/** Deleting is refused once an athlete answered (M5-D19); the API's message says so. */
export function DeleteAssignmentDialog({
  assignment,
  onClose,
}: {
  assignment: Assignment;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const invalidate = useInvalidateAssignments();
  const remove = useMutation({
    ...deleteApiAssignmentsByIdMutation(),
    // Leave first, so the screen of the deleted row is gone before anything is refetched.
    onSuccess: async () => {
      await navigate(`/semana?week=${weekOfDay(assignment.date)}`, { replace: true });
      void invalidate();
    },
    onError: () => void invalidate(),
  });

  return (
    <Dialog title="Excluir este treino agendado?" role="alertdialog" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          O treino continua na biblioteca; só este agendamento é apagado, e isso não poderá ser
          desfeito.
        </p>
        {remove.isError && <FormError>{assignmentErrorMessage(remove.error)}</FormError>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={remove.isPending}
            onClick={() => remove.mutate({ path: { id: assignment.id } })}
          >
            {remove.isPending ? 'Excluindo…' : 'Excluir'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

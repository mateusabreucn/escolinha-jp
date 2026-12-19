import { deleteApiTrainingsByIdMutation, type Training } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { readApiError } from '@/features/auth/api-error';
import { DELETE_ERROR, IN_USE } from './labels';
import { useInvalidateTrainings } from './use-invalidate-trainings';

function DeleteDialog({ training, onClose }: { training: Training; onClose: () => void }) {
  const navigate = useNavigate();
  const invalidate = useInvalidateTrainings();
  const remove = useMutation({
    ...deleteApiTrainingsByIdMutation(),
    onSuccess: () => {
      void invalidate();
      void navigate('/treinos');
    },
    // A training assigned in the meantime: reload it so the button turns into the explanation.
    onError: (error) => {
      if (readApiError(error)?.code === 'training_in_use') void invalidate();
    },
  });
  const inUse = remove.isError && readApiError(remove.error)?.code === 'training_in_use';

  return (
    <Dialog title={`Excluir "${training.title}"?`} role="alertdialog" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">Este treino será excluído e isso não poderá ser desfeito.</p>
        {remove.isError && (
          <p role="alert" className="text-sm font-medium text-danger">
            {inUse ? IN_USE : DELETE_ERROR}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={remove.isPending}
            onClick={() => remove.mutate({ path: { id: training.id } })}
          >
            {remove.isPending ? 'Excluindo…' : 'Excluir treino'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * "Excluir treino" with a confirmation. A training that was ever assigned cannot be deleted
 * (M5-D19), so the button is replaced by the reason.
 */
export function DeleteTraining({ training }: { training: Training }) {
  const [open, setOpen] = useState(false);
  if (training.inUse) return <p className="text-sm text-muted-foreground">{IN_USE}</p>;
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        className="self-start text-danger"
        onClick={() => setOpen(true)}
      >
        <Trash2 aria-hidden className="size-4" />
        Excluir treino
      </Button>
      {open && <DeleteDialog training={training} onClose={() => setOpen(false)} />}
    </>
  );
}

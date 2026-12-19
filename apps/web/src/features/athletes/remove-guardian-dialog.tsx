import {
  deleteApiAthletesByIdGuardiansByPersonIdMutation,
  type Guardian,
} from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { messageForError } from '@/features/auth/api-error';
import { useInvalidateAthletes } from './hooks';
import { ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR } from './labels';

/**
 * Confirms removing a guardian link. The API refuses the last guardian of a minor
 * (`last_guardian`); its message is shown and the guardian stays.
 */
export function RemoveGuardianDialog({
  athleteId,
  guardian,
  onClose,
  onRemoved,
}: {
  athleteId: string;
  guardian: Guardian;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const invalidate = useInvalidateAthletes();
  const remove = useMutation({
    ...deleteApiAthletesByIdGuardiansByPersonIdMutation(),
    onSuccess: () => void invalidate(),
  });

  return (
    <Dialog role="alertdialog" title="Remover responsável?" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          {guardian.fullName} deixará de ser responsável por este atleta e perderá o acesso aos
          dados dele. A pessoa continua cadastrada.
        </p>
        {remove.isError && (
          <p role="alert" className="text-sm font-medium text-danger">
            {messageForError(remove.error, ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR)}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={remove.isPending}
            onClick={() =>
              remove.mutate(
                { path: { id: athleteId, personId: guardian.personId } },
                { onSuccess: onRemoved },
              )
            }
          >
            {remove.isPending ? 'Removendo…' : 'Remover responsável'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

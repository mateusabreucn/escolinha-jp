import {
  putApiTrainingsByIdItemsByItemIdDisciplineMutation,
  type TrainingItem,
} from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DisciplineField } from './discipline-field';
import { linkErrorMessage } from './labels';
import { useInvalidateTrainings } from './use-invalidate-trainings';

/**
 * The discipline link of an exercise whose content is locked (M7-D21): it has its own route,
 * saved on its own and never on a mere change of the select.
 */
export function LockedDisciplineField({
  trainingId,
  item,
}: {
  trainingId: string;
  item: TrainingItem;
}) {
  const id = useId();
  const invalidate = useInvalidateTrainings();
  /** `undefined` until the coach chooses: the stored link shows. */
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const save = useMutation({
    ...putApiTrainingsByIdItemsByItemIdDisciplineMutation(),
    onSettled: invalidate,
  });

  if (!item.recordsResult || item.resultMeasurement === null) return null;

  const value = chosen === undefined ? item.disciplineId : chosen;
  const send = (disciplineId: string | null) =>
    save.mutate({ path: { id: trainingId, itemId: item.id }, body: { disciplineId } });

  return (
    <div className="flex min-w-0 flex-col items-start gap-2 pt-2">
      <div className="w-full">
        <DisciplineField
          id={id}
          exercise={item.exercise}
          distance={item.distance}
          measurement={item.resultMeasurement}
          value={value}
          linkedId={item.disciplineId}
          disabled={save.isPending}
          onChange={(disciplineId) => {
            save.reset();
            setChosen(disciplineId);
          }}
          onConfirm={(disciplineId) => {
            setChosen(disciplineId);
            send(disciplineId);
          }}
        />
      </div>
      {value !== item.disciplineId && (
        <Button type="button" disabled={save.isPending} onClick={() => send(value)}>
          {save.isPending ? 'Salvando…' : 'Salvar prova'}
        </Button>
      )}
      {save.isError && (
        <p role="alert" className="text-sm font-medium text-danger">
          {linkErrorMessage(save.error)}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="text-sm font-medium">
          Prova salva.
        </p>
      )}
    </div>
  );
}

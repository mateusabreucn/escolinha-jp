import { postApiTrainingsByIdDuplicateMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { DUPLICATE_ERROR } from './labels';
import { useInvalidateTrainings } from './use-invalidate-trainings';

/** Copies the training (the copy is owned by the acting coach) and opens the copy. */
export function DuplicateButton({
  trainingId,
  label = 'Duplicar',
}: {
  trainingId: string;
  label?: string;
}) {
  const navigate = useNavigate();
  const invalidate = useInvalidateTrainings();
  const duplicate = useMutation({
    ...postApiTrainingsByIdDuplicateMutation(),
    onSuccess: (copy) => {
      void invalidate();
      void navigate(`/treinos/${copy.id}`);
    },
  });

  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        type="button"
        variant="secondary"
        disabled={duplicate.isPending}
        onClick={() => duplicate.mutate({ path: { id: trainingId } })}
      >
        <Copy aria-hidden className="size-4" />
        {duplicate.isPending ? 'Duplicando…' : label}
      </Button>
      {duplicate.isError && (
        <p role="alert" className="text-sm font-medium text-danger">
          {DUPLICATE_ERROR}
        </p>
      )}
    </div>
  );
}

import {
  putApiFeedbackByFeedbackIdItemsByItemIdSetsBySetNumberReviewMutation,
  type TrainingMarkEntry,
} from '@escolinha/api-client';
import { trainingMarkReviewActionLabels, type TrainingMarkReviewAction } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { TEXTAREA_CLASS } from '@/features/athletes/tab-states';
import { Field } from '@/features/events/result-field';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import { markErrorMessage, SAVE_ERROR } from './labels';
import { useInvalidateMarks } from './mark-queries';

export const reviewPath = ({ feedbackId, itemId, setNumber }: TrainingMarkEntry) => ({
  feedbackId,
  itemId,
  setNumber,
});

/** Excludes or corrects one training repetition; the athlete's answer stays as typed (M7-D22). */
export function ReviewDialog({
  row,
  action,
  onClose,
}: {
  row: TrainingMarkEntry;
  action: TrainingMarkReviewAction;
  onClose: () => void;
}) {
  const invalidate = useInvalidateMarks();
  // The value the reviewer saw: a later read must not replace it.
  const [seen] = useState(row);
  const [mark, setMark] = useState('');
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const review = useMutation({
    ...putApiFeedbackByFeedbackIdItemsByItemIdSetsBySetNumberReviewMutation(),
    onSettled: invalidate,
  });
  const correcting = action === 'correct';

  function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (!reason.trim() || (correcting && !mark.trim())) return;
    review.mutate(
      {
        path: reviewPath(seen),
        body: {
          action,
          ...(correcting ? { mark: mark.trim() } : {}),
          reason: reason.trim(),
          expectedValue: seen.typedValue,
        },
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog title={trainingMarkReviewActionLabels[action]} onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
        <p className="text-sm">Marcado pelo atleta: {seen.typedMark}</p>
        {correcting && (
          <Field
            label="Marca corrigida"
            error={submitted && !mark.trim() ? 'Informe a marca.' : undefined}
          >
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                maxLength={50}
                value={mark}
                onChange={(e) => setMark(e.target.value)}
              />
            )}
          </Field>
        )}
        <Field label="Motivo" error={submitted && !reason.trim() ? 'Informe o motivo.' : undefined}>
          {(control) => (
            <textarea
              {...control}
              rows={2}
              maxLength={300}
              className={TEXTAREA_CLASS}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        {review.isError && <FormError>{markErrorMessage(review.error, SAVE_ERROR)}</FormError>}
        <DialogActions
          submitLabel="Salvar"
          pendingLabel="Salvando…"
          pending={review.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

import {
  getApiParticipationsByIdTravelAuthorizationsOptions,
  postApiTravelAuthorizationsByIdReviewMutation,
  type TravelAuthorizationVersion,
} from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/sonner';
import { FormError, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { AuthorizationUpload } from './authorization-upload';
import { AuthorizationVersions } from './authorization-versions';
import type { StaffEvent } from './event-details';
import { useInvalidateParticipants } from './event-queries';
import { ACTION_ERROR, AUTHORIZATION_ERROR, eventErrorMessage } from './labels';
import type { ParticipantRow } from './pending';

/**
 * "Aprovar" for a pending version; "Pedir novo envio", with a required note, for a pending or an
 * approved one, so a wrong approval can be undone (M7-D11).
 */
function Review({ latest }: { latest: TravelAuthorizationVersion }) {
  const noteId = useId();
  const invalidate = useInvalidateParticipants();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  // Success or not, the versions are read again: someone else may have acted first.
  const review = useMutation({
    ...postApiTravelAuthorizationsByIdReviewMutation(),
    onSuccess: (_saved, variables) => {
      setAsking(false);
      toast.success(
        variables.body.decision === 'approved' ? 'Autorização aprovada.' : 'Novo envio pedido.',
      );
    },
    onSettled: invalidate,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = note.trim();
    setMissing(trimmed === '');
    if (trimmed === '') return;
    review.mutate({
      path: { id: latest.id },
      body: { decision: 'resubmit_requested', note: trimmed },
    });
  }

  const outcome = review.isError ? (
    <FormError>{eventErrorMessage(review.error, ACTION_ERROR)}</FormError>
  ) : null;

  if (latest.status === 'resubmit_requested') return outcome;

  return (
    <div className="flex flex-col gap-3">
      {outcome}
      {asking ? (
        <form noValidate onSubmit={submit} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor={noteId}>O que precisa mudar</Label>
            <textarea
              id={noteId}
              rows={4}
              maxLength={500}
              value={note}
              aria-invalid={missing}
              aria-describedby={missing ? `${noteId}-error` : undefined}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-invalid:border-danger"
              onChange={(change) => {
                setNote(change.target.value);
                setMissing(false);
              }}
            />
            {missing && (
              <p id={`${noteId}-error`} role="alert" className="text-sm font-medium text-danger">
                Explique o que precisa mudar.
              </p>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={() => setAsking(false)}>
              Voltar
            </Button>
            <Button type="submit" disabled={review.isPending}>
              {review.isPending ? 'Enviando…' : 'Enviar pedido'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={() => setAsking(true)}>
            Pedir novo envio
          </Button>
          {latest.status === 'pending' && (
            <Button
              type="button"
              disabled={review.isPending}
              onClick={() =>
                review.mutate({ path: { id: latest.id }, body: { decision: 'approved' } })
              }
            >
              {review.isPending ? 'Aprovando…' : 'Aprovar'}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** The versions of a signed term, the review (not on a cancelled event) and the upload. */
export function AuthorizationDialog({
  event,
  row,
  onClose,
}: {
  event: StaffEvent;
  row: ParticipantRow;
  onClose: () => void;
}) {
  const query = useQuery({
    ...getApiParticipationsByIdTravelAuthorizationsOptions({
      path: { id: row.participationId },
    }),
    retry: false,
  });

  let body: ReactNode;
  if (query.data) {
    const [latest] = query.data.versions;
    body = (
      <div className="flex flex-col gap-4">
        <AuthorizationVersions versions={query.data.versions} />
        {/* Keyed: a newer version starts with a clean review. */}
        {latest && event.cancelledAt === null && <Review key={latest.id} latest={latest} />}
        {/* The paper term a family handed in (M7-D11). */}
        <AuthorizationUpload
          participationId={row.participationId}
          canUpload={query.data.canUpload}
          label="Enviar autorização"
        />
      </div>
    );
  } else if (query.isPending) {
    body = <LoadingNote />;
  } else {
    body = <RetryNote message={AUTHORIZATION_ERROR} onRetry={() => void query.refetch()} />;
  }

  return (
    <Dialog title={`Autorização de viagem de ${row.name}`} onClose={onClose}>
      {body}
    </Dialog>
  );
}

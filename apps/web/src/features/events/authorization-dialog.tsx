import {
  client,
  getApiParticipationsByIdTravelAuthorizationsOptions,
  postApiTravelAuthorizationsByIdReviewMutation,
  type TravelAuthorizationVersion,
} from '@escolinha/api-client';
import { travelAuthorizationStatusLabels } from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Badge, FormError, LoadingNote, RetryNote, StatusNote } from '@/features/groups/ui-parts';
import { formatDateTime } from '@/lib/format-date-time';
import type { StaffEvent } from './event-details';
import { useInvalidateParticipants } from './event-queries';
import { ACTION_ERROR, AUTHORIZATION_ERROR, eventErrorMessage } from './labels';
import type { ParticipantRow } from './pending';

function Version({ version }: { version: TravelAuthorizationVersion }) {
  const file = client.buildUrl({
    url: '/api/travel-authorizations/{id}/file',
    path: { id: version.id },
  });
  return (
    <li
      aria-label={`Versão ${version.version}`}
      className="flex min-w-0 flex-col gap-1 rounded-md border border-border p-3 text-sm"
    >
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">Versão {version.version}</span>
        <Badge>{travelAuthorizationStatusLabels[version.status]}</Badge>
      </p>
      <p className="[overflow-wrap:anywhere]">
        {`Enviada por ${version.uploadedBy.name} em ${formatDateTime(version.uploadedAt)}`}
      </p>
      {version.reviewedBy && version.reviewedAt && (
        <p>{`Analisada por ${version.reviewedBy.name} em ${formatDateTime(version.reviewedAt)}`}</p>
      )}
      {version.reviewNote && (
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">Recado: {version.reviewNote}</p>
      )}
      <a
        href={file}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Abrir arquivo da versão ${version.version} (abre em uma nova aba)`}
        className="inline-flex min-h-11 max-w-full items-center gap-2 self-start font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="break-all">{version.originalName}</span>
        <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
      </a>
    </li>
  );
}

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
    onSuccess: () => setAsking(false),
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

  const outcome = review.isSuccess ? (
    <StatusNote>
      {review.variables.body.decision === 'approved'
        ? 'Autorização aprovada.'
        : 'Novo envio pedido.'}
    </StatusNote>
  ) : review.isError ? (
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
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              Voltar
            </Button>
            <Button type="submit" disabled={review.isPending}>
              {review.isPending ? 'Enviando…' : 'Enviar pedido'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => setAsking(true)}>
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

/** The versions of a signed term and, on an event that is not cancelled, the review. */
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
        <ul aria-label="Versões" className="flex flex-col gap-2">
          {query.data.versions.map((version) => (
            <Version key={version.id} version={version} />
          ))}
        </ul>
        {/* Keyed: a newer version starts with a clean review. */}
        {latest && event.cancelledAt === null && <Review key={latest.id} latest={latest} />}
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

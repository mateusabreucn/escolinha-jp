import {
  deleteApiAttendanceJustificationsByIdMutation,
  getApiAthletesByIdAttendanceJustificationsOptions,
  type AttendanceJustification,
} from '@escolinha/api-client';
import { justificationStatusLabels, type JustificationStatus } from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { messageForError, readApiError } from '@/features/auth/api-error';
import { Badge, FormError, LoadingNote, RetryNote, StatusNote } from '@/features/groups/ui-parts';
import { formatDateTime } from '@/lib/format-date-time';
import { isDenied } from './denied';
import {
  CANCELLED_NOTE,
  CANCEL_ERROR,
  FORBIDDEN,
  JUSTIFICATIONS_TITLE,
  LIST_DENIED,
  LIST_ERROR,
  periodLabel,
} from './justification-labels';
import { JustificationBody } from './justification-parts';
import { useInvalidateAttendance } from './use-invalidate-attendance';

const statusTones: Record<JustificationStatus, 'neutral' | 'accent' | 'danger'> = {
  pending: 'accent',
  accepted: 'neutral',
  refused: 'danger',
  cancelled: 'neutral',
};

/** The refusals of a cancel that say the list on screen is out of date. */
const OUTDATED = ['justification_decided', 'justification_cancelled', 'justification_not_found'];

function Decision({ justification }: { justification: AttendanceJustification }) {
  const { status, decidedBy, decidedAt, decisionNote } = justification;
  if (decidedBy === null || decidedAt === null) return null;
  return (
    <div className="flex flex-col gap-1 rounded-md bg-muted p-2 text-sm">
      <p className="wrap-anywhere">
        {justificationStatusLabels[status]} por {decidedBy.fullName} em {formatDateTime(decidedAt)}
      </p>
      {decisionNote && (
        <p className="whitespace-pre-line wrap-anywhere">
          <span className="font-medium">Observação: </span>
          {decisionNote}
        </p>
      )}
    </div>
  );
}

function CancelDialog({
  justification,
  onClose,
  onDone,
}: {
  justification: AttendanceJustification;
  onClose: () => void;
  /** The list is out of date: cancelled now, or the API says why it cannot be. */
  onDone: (outcome: { ok: boolean; message: string }) => void;
}) {
  const cancel = useMutation(deleteApiAttendanceJustificationsByIdMutation());

  function confirm() {
    cancel.mutate(
      { path: { id: justification.id } },
      {
        onSuccess: () => onDone({ ok: true, message: CANCELLED_NOTE }),
        onError: (error) => {
          const code = readApiError(error)?.code;
          if (code === 'forbidden') onDone({ ok: false, message: FORBIDDEN });
          else if (code !== undefined && OUTDATED.includes(code)) {
            onDone({ ok: false, message: messageForError(error, OUTDATED, CANCEL_ERROR) });
          }
        },
      },
    );
  }

  return (
    <Dialog
      title={`Cancelar a justificativa de ${periodLabel(justification)}?`}
      role="alertdialog"
      onClose={onClose}
    >
      <div className="flex flex-col gap-3">
        <p>Ela deixa de ser analisada. Se precisar, você pode enviar outra.</p>
        {cancel.isError && <FormError>{CANCEL_ERROR}</FormError>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Voltar
          </Button>
          <Button type="button" disabled={cancel.isPending} onClick={confirm}>
            {cancel.isPending ? 'Cancelando…' : 'Cancelar justificativa'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** The athlete's justifications, newest first (M6-D14); "Cancelar" where the API allows it. */
export function JustificationList({ athleteId }: { athleteId: string }) {
  const headingId = useId();
  const query = useQuery({
    ...getApiAthletesByIdAttendanceJustificationsOptions({ path: { id: athleteId } }),
    retry: false,
  });
  const [cancelling, setCancelling] = useState<AttendanceJustification | null>(null);
  const [outcome, setOutcome] = useState<{ ok: boolean; message: string } | null>(null);
  const invalidate = useInvalidateAttendance();

  let body: ReactNode;
  if (query.isError && isDenied(query.error)) {
    body = <p role="alert">{LIST_DENIED}</p>;
  } else if (query.data === undefined) {
    body = query.isError ? (
      <RetryNote message={LIST_ERROR} onRetry={() => void query.refetch()} />
    ) : (
      <LoadingNote />
    );
  } else if (query.data.justifications.length === 0) {
    body = <p className="text-sm text-muted-foreground">Nenhuma justificativa enviada.</p>;
  } else {
    body = (
      <ul aria-label="Justificativas do atleta" className="flex flex-col gap-3">
        {query.data.justifications.map((justification) => {
          const period = periodLabel(justification);
          return (
            <li
              key={justification.id}
              aria-label={period}
              className="flex flex-col gap-2 rounded-lg border border-border p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="text-base font-semibold">{period}</h3>
                <Badge tone={statusTones[justification.status]}>
                  {justificationStatusLabels[justification.status]}
                </Badge>
              </div>
              <JustificationBody justification={justification} />
              <Decision justification={justification} />
              {justification.canCancel && (
                <Button
                  type="button"
                  variant="outline"
                  className="self-start"
                  aria-label={`Cancelar a justificativa de ${period}`}
                  onClick={() => {
                    setOutcome(null);
                    setCancelling(justification);
                  }}
                >
                  Cancelar
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-lg font-semibold">
        {JUSTIFICATIONS_TITLE}
      </h2>
      {outcome &&
        (outcome.ok ? (
          <StatusNote>{outcome.message}</StatusNote>
        ) : (
          <FormError>{outcome.message}</FormError>
        ))}
      {body}
      {cancelling && (
        <CancelDialog
          justification={cancelling}
          onClose={() => setCancelling(null)}
          onDone={(result) => {
            setCancelling(null);
            setOutcome(result);
            void invalidate();
          }}
        />
      )}
    </section>
  );
}

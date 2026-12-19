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
import { DecisionDialog, type Decision as DecisionValue } from './decision-dialog';
import { isDenied } from './denied';
import {
  CANCELLED_NOTE,
  CANCEL_ERROR,
  CHANGE_DECISION,
  FORBIDDEN,
  JUSTIFICATIONS_TITLE,
  LIST_DENIED,
  LIST_ERROR,
  notDecided,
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

/** What "Mudar decisão" offers on a decided one (M6-D14): the other decision. */
const otherDecision: Partial<Record<JustificationStatus, DecisionValue>> = {
  accepted: 'refused',
  refused: 'accepted',
};

/** The refusals of a cancel that say the list on screen is out of date. */
const OUTDATED = ['justification_decided', 'justification_cancelled', 'justification_not_found'];

interface Outcome {
  ok: boolean;
  message: string;
}

/** What a refusal says about a list that is out of date; `null` when it is worth trying again. */
function refusalOutcome(error: unknown): Outcome | null {
  const code = readApiError(error)?.code;
  if (code === 'forbidden') return { ok: false, message: FORBIDDEN };
  if (code === undefined || !OUTDATED.includes(code)) return null;
  return { ok: false, message: messageForError(error, OUTDATED, CANCEL_ERROR) };
}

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
  onSettled,
}: {
  justification: AttendanceJustification;
  onClose: () => void;
  /** The list is out of date: that one is cancelled, or the API says why it cannot be. */
  onSettled: (justificationId: string, outcome: Outcome) => void;
}) {
  const cancel = useMutation({
    ...deleteApiAttendanceJustificationsByIdMutation(),
    // On the mutation itself, not on `mutate`: these also run when the confirmation was closed
    // while the request was out.
    onSuccess: (_empty, { path }) => onSettled(path.id, { ok: true, message: CANCELLED_NOTE }),
    onError: (error, { path }) => {
      const outcome = refusalOutcome(error);
      if (outcome) onSettled(path.id, outcome);
    },
  });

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
          <Button type="button" variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button
            type="button"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate({ path: { id: justification.id } })}
          >
            {cancel.isPending ? 'Cancelando…' : 'Cancelar justificativa'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * The athlete's justifications, newest first (M6-D14); "Cancelar" and, on a decided one, "Mudar
 * decisão" where the API allows it.
 */
export function JustificationList({ athleteId }: { athleteId: string }) {
  const headingId = useId();
  const query = useQuery({
    ...getApiAthletesByIdAttendanceJustificationsOptions({ path: { id: athleteId } }),
    retry: false,
  });
  const [cancelling, setCancelling] = useState<AttendanceJustification | null>(null);
  const [changing, setChanging] = useState<{
    justification: AttendanceJustification;
    decision: DecisionValue;
  } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const invalidate = useInvalidateAttendance();

  function settle(id: string, result: Outcome) {
    // Only the confirmation of that justification closes: another one may be open by now.
    setCancelling((open) => (open?.id === id ? null : open));
    setChanging((open) => (open?.justification.id === id ? null : open));
    setOutcome(result);
    void invalidate();
  }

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
          const decision = otherDecision[justification.status];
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
                  variant="secondary"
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
              {justification.canDecide && decision && (
                <Button
                  type="button"
                  variant="secondary"
                  className="self-start"
                  aria-label={`${CHANGE_DECISION} da justificativa de ${period}`}
                  onClick={() => {
                    setOutcome(null);
                    setChanging({ justification, decision });
                  }}
                >
                  {CHANGE_DECISION}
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
          onSettled={settle}
        />
      )}
      {changing && (
        <DecisionDialog
          {...changing}
          onClose={() => setChanging(null)}
          onSettled={settle}
          onUnseenFailure={(justification) =>
            setOutcome({ ok: false, message: notDecided(periodLabel(justification)) })
          }
        />
      )}
    </section>
  );
}

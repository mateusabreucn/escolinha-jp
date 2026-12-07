import {
  getApiAttendanceJustificationsOptions,
  getApiAttendanceJustificationsQueryKey,
  postApiAttendanceJustificationsByIdDecisionMutation,
  type AttendanceJustification,
  type AttendanceJustificationList,
} from '@escolinha/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormField, TEXTAREA_CLASS } from '@/features/athletes/tab-states';
import { messageForError, readApiError } from '@/features/auth/api-error';
import {
  DialogActions,
  FormError,
  LoadingNote,
  RetryNote,
  StatusNote,
} from '@/features/groups/ui-parts';
import { isDenied } from './denied';
import {
  DECISION_ERROR,
  FORBIDDEN,
  MAX_DECISION_NOTE_LENGTH,
  NOTE_TOO_LONG,
  QUEUE_DENIED,
  QUEUE_EMPTY,
  QUEUE_ERROR,
  periodLabel,
} from './justification-labels';
import { JustificationBody } from './justification-parts';
import { PENDING_QUEUE_QUERY } from './query-keys';
import { useInvalidateAttendance } from './use-invalidate-attendance';

type Decision = 'accepted' | 'refused';

const decisionLabels: Record<Decision, { action: string; done: string }> = {
  accepted: { action: 'Aceitar', done: 'Justificativa aceita.' },
  refused: { action: 'Recusar', done: 'Justificativa recusada.' },
};

/** The refusals of a decision that say the queue on screen is out of date. */
const OUTDATED = ['justification_cancelled', 'justification_not_found', 'attendance_month_closed'];

interface Outcome {
  ok: boolean;
  message: string;
}

/** What a refusal says about a queue that is out of date; `null` when it is worth trying again. */
function refusalOutcome(error: unknown): Outcome | null {
  const code = readApiError(error)?.code;
  if (code === 'forbidden') return { ok: false, message: FORBIDDEN };
  if (code === undefined || !OUTDATED.includes(code)) return null;
  return { ok: false, message: messageForError(error, OUTDATED, DECISION_ERROR) };
}

function DecisionDialog({
  justification,
  decision,
  onClose,
  onSettled,
}: {
  justification: AttendanceJustification;
  decision: Decision;
  onClose: () => void;
  /** That justification is no longer waiting: decided now, or the API says why it cannot be. */
  onSettled: (justificationId: string, outcome: Outcome) => void;
}) {
  const noteId = useId();
  const [note, setNote] = useState('');
  const [tooLong, setTooLong] = useState(false);
  const decide = useMutation({
    ...postApiAttendanceJustificationsByIdDecisionMutation(),
    // On the mutation itself, not on `mutate`: these also run when the dialog was closed while
    // the request was out. What was sent says which justification the answer is about.
    onSuccess: (_decided, { path, body }) =>
      onSettled(path.id, { ok: true, message: decisionLabels[body.decision].done }),
    onError: (error, { path }) => {
      const outcome = refusalOutcome(error);
      if (outcome) onSettled(path.id, outcome);
    },
  });
  const { action } = decisionLabels[decision];

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = note.trim();
    setTooLong(text.length > MAX_DECISION_NOTE_LENGTH);
    if (text.length > MAX_DECISION_NOTE_LENGTH) return;
    decide.mutate({
      path: { id: justification.id },
      body: { decision, ...(text === '' ? {} : { note: text }) },
    });
  }

  return (
    <Dialog
      title={`${action} a justificativa de ${justification.athlete.fullName}?`}
      onClose={onClose}
    >
      <form noValidate onSubmit={submit} className="flex flex-col gap-3">
        <p>{periodLabel(justification)}</p>
        <FormField
          id={noteId}
          label="Observação (opcional)"
          error={tooLong ? NOTE_TOO_LONG : undefined}
        >
          {(describedBy) => (
            <textarea
              id={noteId}
              rows={3}
              autoComplete="off"
              className={TEXTAREA_CLASS}
              value={note}
              aria-invalid={tooLong}
              aria-describedby={describedBy}
              onChange={(event) => setNote(event.target.value)}
            />
          )}
        </FormField>
        <p className="text-sm text-muted-foreground">A família vê esta observação.</p>
        {decide.isError && <FormError>{DECISION_ERROR}</FormError>}
        <DialogActions
          submitLabel={action}
          pendingLabel="Salvando…"
          pending={decide.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

function QueueItem({
  justification,
  onDecide,
}: {
  justification: AttendanceJustification;
  onDecide: (decision: Decision) => void;
}) {
  const { athlete } = justification;
  const period = periodLabel(justification);
  return (
    <li
      aria-label={athlete.fullName}
      className="flex flex-col gap-2 rounded-lg border border-border p-3"
    >
      <Link
        to={`/atletas/${athlete.id}?aba=frequencia`}
        className="flex min-h-11 items-center self-start text-base font-semibold text-primary underline wrap-anywhere focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {athlete.fullName}
      </Link>
      <p className="font-medium">{period}</p>
      <JustificationBody justification={justification} />
      {justification.canDecide && (
        <div className="grid grid-cols-2 gap-2 sm:flex">
          {(['accepted', 'refused'] as const).map((decision) => (
            <Button
              key={decision}
              type="button"
              variant={decision === 'accepted' ? 'default' : 'outline'}
              aria-label={`${decisionLabels[decision].action} a justificativa de ${athlete.fullName}, ${period}`}
              onClick={() => onDecide(decision)}
            >
              {decisionLabels[decision].action}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}

/**
 * The decider's queue (M6-D14, D19): the pending justifications the viewer may decide, oldest
 * first, with "Aceitar" and "Recusar". The "Justificativas" tab of `/frequencia` mounts it (M6-10).
 */
export function JustificationQueue() {
  const query = useQuery({
    ...getApiAttendanceJustificationsOptions(PENDING_QUEUE_QUERY),
    retry: false,
  });
  const [deciding, setDeciding] = useState<{
    justification: AttendanceJustification;
    decision: Decision;
  } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const queryClient = useQueryClient();
  const invalidate = useInvalidateAttendance();

  function settle(id: string, result: Outcome) {
    if (result.ok) {
      // It leaves at once, without waiting for the queue to be read again.
      queryClient.setQueryData<AttendanceJustificationList>(
        getApiAttendanceJustificationsQueryKey(PENDING_QUEUE_QUERY),
        (list) => list && { justifications: list.justifications.filter((one) => one.id !== id) },
      );
    }
    // Only a dialog of that justification closes: another one may have been opened meanwhile.
    setDeciding((open) => (open?.justification.id === id ? null : open));
    setOutcome(result);
    void invalidate();
  }

  let body: ReactNode;
  if (query.isError && isDenied(query.error)) {
    body = <p role="alert">{QUEUE_DENIED}</p>;
  } else if (query.data === undefined) {
    body = query.isError ? (
      <RetryNote message={QUEUE_ERROR} onRetry={() => void query.refetch()} />
    ) : (
      <LoadingNote />
    );
  } else if (query.data.justifications.length === 0) {
    body = <p>{QUEUE_EMPTY}</p>;
  } else {
    body = (
      <ul aria-label="Justificativas pendentes" className="flex flex-col gap-3">
        {query.data.justifications.map((justification) => (
          <QueueItem
            key={justification.id}
            justification={justification}
            onDecide={(decision) => {
              setOutcome(null);
              setDeciding({ justification, decision });
            }}
          />
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {outcome &&
        (outcome.ok ? (
          <StatusNote>{outcome.message}</StatusNote>
        ) : (
          <FormError>{outcome.message}</FormError>
        ))}
      {body}
      {deciding && (
        <DecisionDialog {...deciding} onClose={() => setDeciding(null)} onSettled={settle} />
      )}
    </div>
  );
}

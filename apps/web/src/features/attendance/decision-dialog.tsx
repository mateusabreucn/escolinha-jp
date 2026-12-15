import {
  postApiAttendanceJustificationsByIdDecisionMutation,
  type AttendanceJustification,
} from '@escolinha/api-client';
import { MAX_DECISION_NOTE_LENGTH } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { FormField, TEXTAREA_CLASS } from '@/features/athletes/tab-states';
import { messageForError, readApiError } from '@/features/auth/api-error';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import {
  DECISION_ERROR,
  FORBIDDEN,
  NOTE_TOO_LONG,
  OLD_NOTE_DROPPED,
  periodLabel,
} from './justification-labels';
import { useMounted } from './use-mounted';

export type Decision = 'accepted' | 'refused';

export const decisionLabels: Record<Decision, { action: string; done: string }> = {
  accepted: { action: 'Aceitar', done: 'Justificativa aceita.' },
  refused: { action: 'Recusar', done: 'Justificativa recusada.' },
};

/** The refusals of a decision that say what is on screen is out of date. */
const OUTDATED = ['justification_cancelled', 'justification_not_found', 'attendance_month_closed'];

export interface DecisionOutcome {
  ok: boolean;
  message: string;
}

/** What a refusal says about a screen that is out of date; `null` when it is worth trying again. */
function refusalOutcome(error: unknown): DecisionOutcome | null {
  const code = readApiError(error)?.code;
  if (code === 'forbidden') return { ok: false, message: FORBIDDEN };
  if (code === undefined || !OUTDATED.includes(code)) return null;
  return { ok: false, message: messageForError(error, OUTDATED, DECISION_ERROR) };
}

/**
 * The confirmation of one decision (M6-D14), with the optional note. The queue uses it on a pending
 * justification, the athlete's list to change a decided one: the new note replaces the old one, and
 * no note at all removes it.
 */
export function DecisionDialog({
  justification,
  decision,
  onClose,
  onSettled,
  onUnseenFailure,
}: {
  justification: AttendanceJustification;
  decision: Decision;
  onClose: () => void;
  /** That justification is not what is on screen: decided now, or the API says why it cannot be. */
  onSettled: (justificationId: string, outcome: DecisionOutcome) => void;
  /** A failure worth trying again, after the dialog was closed: nobody sees its error line. */
  onUnseenFailure: (justification: AttendanceJustification) => void;
}) {
  const noteId = useId();
  const [note, setNote] = useState('');
  const [tooLong, setTooLong] = useState(false);
  const mounted = useMounted();
  // Two taps can both arrive before the button is drawn disabled: only the first one sends.
  const sending = useRef(false);
  const decide = useMutation({
    ...postApiAttendanceJustificationsByIdDecisionMutation(),
    // On the mutation itself, not on `mutate`: these also run when the dialog was closed while
    // the request was out. What was sent says which justification the answer is about.
    onSuccess: (_decided, { path, body }) =>
      onSettled(path.id, { ok: true, message: decisionLabels[body.decision].done }),
    onError: (error, { path }) => {
      const outcome = refusalOutcome(error);
      if (outcome) onSettled(path.id, outcome);
      else if (!mounted.current) onUnseenFailure(justification);
    },
    onSettled: () => {
      sending.current = false;
    },
  });
  const { action } = decisionLabels[decision];

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = note.trim();
    setTooLong(text.length > MAX_DECISION_NOTE_LENGTH);
    if (text.length > MAX_DECISION_NOTE_LENGTH || sending.current) return;
    sending.current = true;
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
        {justification.decisionNote && (
          <p className="text-sm text-muted-foreground">{OLD_NOTE_DROPPED}</p>
        )}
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

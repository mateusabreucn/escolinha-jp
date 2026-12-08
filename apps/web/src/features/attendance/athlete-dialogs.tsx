import {
  postApiAttendanceSessionsByIdAthletesByAthleteIdRemoveMutation,
  postApiAttendanceSessionsByIdAthletesMutation,
} from '@escolinha/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { messageForError, readApiError } from '@/features/auth/api-error';
import { useInvalidateParticipants } from '@/features/events/event-queries';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import {
  AthleteTargetPicker,
  type PickedAthlete,
} from '@/features/trainings/athlete-target-picker';
import { FormField, TEXTAREA_CLASS } from '@/features/trainings/form-parts';
import { invalidateRollCallCounts } from './invalidate-roll-call-counts';
import { MONTH_CLOSED, ROLL_CALL_MESSAGE_CODES } from './labels';
import { storeAddedRecord, storeRemovedAthlete } from './offline-queue';
import type { RollCallTarget } from './source';

const ACTION_ERROR = 'Não foi possível concluir a ação. Tente novamente.';
/** Most characters of a removal reason (M6-D9). */
const REASON_MAX = 200;

const errorMessage = (error: unknown) =>
  messageForError(error, ROLL_CALL_MESSAGE_CODES, ACTION_ERROR);

interface SessionRef {
  userId: string;
  sessionId: string;
  target: RollCallTarget;
}

interface DialogProps {
  session: SessionRef;
  /** The month closed, perhaps while this dialog was open: nothing can be sent (M6-D11). */
  monthClosed: boolean;
  /** The API refused because the month is closed: it is read again. */
  onMonthRefused: () => void;
  onClose: () => void;
}

const refusedByMonth = (error: unknown) => readApiError(error)?.code === 'attendance_month_closed';

/**
 * "Incluir atleta" (M6-D9): any athlete the picker lists (active or on leave), added marked
 * present by the server. Online only, so the answer is stored at once.
 */
export function AddAthleteDialog({ session, monthClosed, onMonthRefused, onClose }: DialogProps) {
  const queryClient = useQueryClient();
  const invalidateParticipants = useInvalidateParticipants();
  const [picked, setPicked] = useState<PickedAthlete | null>(null);
  const [missing, setMissing] = useState(false);
  const add = useMutation({
    ...postApiAttendanceSessionsByIdAthletesMutation(),
    onSuccess: async (record) => {
      invalidateRollCallCounts(queryClient, session.target);
      // On an exclusive event the athlete also became a participant (M7-D33).
      if (session.target.kind === 'event') invalidateParticipants();
      await storeAddedRecord(session.userId, session.sessionId, record);
      onClose();
    },
    onError: (error) => {
      if (refusedByMonth(error)) onMonthRefused();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (monthClosed) return;
    if (!picked) {
      setMissing(true);
      return;
    }
    add.mutate({ path: { id: session.sessionId }, body: { athleteId: picked.id } });
  }

  return (
    <Dialog title="Incluir atleta" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <AthleteTargetPicker
          selected={picked}
          error={missing && !picked ? 'Escolha um atleta.' : undefined}
          onSelect={setPicked}
        />
        {add.isError ? (
          <FormError>{errorMessage(add.error)}</FormError>
        ) : (
          monthClosed && <FormError>{MONTH_CLOSED}</FormError>
        )}
        <DialogActions
          submitLabel="Incluir"
          pendingLabel="Incluindo…"
          pending={add.isPending}
          disabled={monthClosed}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

/**
 * "Remover da chamada" with a mandatory reason (M6-D9). Online only. Marks of the athlete still
 * waiting on this phone go with the row, and the dialog says so before.
 */
export function RemoveAthleteDialog({
  session,
  athlete,
  queuedMarks,
  monthClosed,
  onMonthRefused,
  onClose,
}: DialogProps & {
  athlete: { athleteId: string; fullName: string };
  queuedMarks: number;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const remove = useMutation({
    ...postApiAttendanceSessionsByIdAthletesByAthleteIdRemoveMutation(),
    onSuccess: async () => {
      invalidateRollCallCounts(queryClient, session.target);
      await storeRemovedAthlete(session.userId, session.sessionId, athlete.athleteId);
      onClose();
    },
    onError: (error) => {
      if (refusedByMonth(error)) onMonthRefused();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (monthClosed) return;
    const trimmed = reason.trim();
    if (trimmed === '') {
      setMissing(true);
      return;
    }
    remove.mutate({
      path: { id: session.sessionId, athleteId: athlete.athleteId },
      body: { reason: trimmed },
    });
  }

  return (
    <Dialog title={`Remover ${athlete.fullName} da chamada?`} onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          A pessoa sai das contagens desta chamada e pode ser incluída de novo depois.
        </p>
        {queuedMarks > 0 && (
          <p className="text-sm font-medium">
            As marcações desta pessoa ainda não enviadas serão descartadas.
          </p>
        )}
        <FormField
          id={`${id}-reason`}
          label="Motivo"
          hint="Por exemplo: saiu do grupo antes desta data."
          error={missing && reason.trim() === '' ? 'Informe o motivo.' : undefined}
        >
          {(describedBy) => (
            <textarea
              id={`${id}-reason`}
              rows={3}
              maxLength={REASON_MAX}
              value={reason}
              aria-invalid={missing && reason.trim() === ''}
              aria-describedby={describedBy}
              className={TEXTAREA_CLASS}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </FormField>
        {remove.isError ? (
          <FormError>{errorMessage(remove.error)}</FormError>
        ) : (
          monthClosed && <FormError>{MONTH_CLOSED}</FormError>
        )}
        <DialogActions
          submitLabel="Remover"
          pendingLabel="Removendo…"
          pending={remove.isPending}
          disabled={monthClosed}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
